/**
 * The lists "New releases" and "Coming soon": films by their first reported release day, from the
 * English Wikipedia and Wikidata, in a table of their own. No film of the catalogue changes.
 *
 *   npm run releases:refresh                               # network: fills the lists of today
 *   npm run releases:refresh -- --dir <folder> --day 2026-12-24
 *   npm run releases:refresh -- --force                    # runs again on a day that is finished
 *   npm run releases:refresh -- --report <file>            # also writes the listed films with their statements
 *
 * Every read ends before the one short write, so a run that fails or is cancelled leaves the last
 * good lists. Run again on the same day, it takes the answers it has from its cache.
 *
 * While a server holds the data folder, the command runs the refresh as an admin job there and
 * prints its log. It exits with 2 when the admin of that server is not open to it.
 */
import { rmSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { getTableColumns, gt, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { isMain, runCli } from '../../cli.ts';
import { DEFAULT_DATABASE_URL, openDb, pgliteDir, type Db } from '../../db/client.ts';
import { newRelease, type ReleaseStatement } from '../../db/schema.ts';
import { liveServer } from '../../db/server-marker.ts';
import { cacheDir } from '../cache-root.ts';
import { fixtureFetchFromEnv } from '../fixture-fetch.ts';
import { realSleep } from '../http-cache.ts';
import { refuseUnmarkedServer, runServerJob } from '../server-job.ts';
import { readStep, writeStep } from '../setup-state.ts';
import { createWikidataClient } from '../wikidata/client.ts';
import { chunks } from '../wikidata/ingest.ts';
import { byQid } from '../wikidata/queries.ts';
import { createWikipediaClient, type ApiOptions } from '../wikipedia/client.ts';
import { createViewsClient } from '../wikipedia/views.ts';
import { releaseCandidates, type Candidates } from './candidates.ts';
import { addDays, recentWindow, soonWindow } from './window.ts';

export const STEP = 'new-releases';
/** Films per list: about 60 films have 20,000 views a week, and a person does not read further than 100. */
export const LIST_CAP = 100;
/** A whole week, so no film gains or loses by its weekday. */
export const VIEW_DAYS = 7;
/** Days asked for: the week, and a reserve for the last days, which the source counts late. */
export const VIEW_RESERVE_DAYS = 12;
/** The week ends on the last day that this share of the films has a count for. */
const VIEW_SHARE = 0.9;
/** An older last day than this many days keeps the views of the earlier run. */
const VIEW_MAX_AGE = 4;

/** The least films of a good run: about 40% (two sources and "New releases") or half ("Coming soon") of the measured 262, 118, 364 and 123. */
const LEAST = { recent: 100, soon: 60, infobox: 100, wikidata: 40 } as const;
/** A run with less than this share of the last good run has lost a part of a source. */
const LEAST_SHARE = 0.5;
/** Release fields that must give a date; 2,325 of 2,326 did. Less means that the template changed. */
const READABLE_SHARE = 0.9;

const GUARDED = { recent: 'films in "New releases"', soon: 'films in "Coming soon"', infobox: 'films dated by the infobox', wikidata: 'films dated by Wikidata' } as const;
type Guarded = keyof typeof GUARDED;

export interface RefreshOptions extends Pick<ApiOptions, 'fetch' | 'sleep'> {
  /** The day of the lists, `YYYY-MM-DD`. */
  day: string;
  /** Holds the answers of a run until it succeeds. */
  cacheDir: string;
  /** Runs on a finished day too, with new answers. */
  force?: boolean;
  log?: (line: string) => void;
  /** Runs between requests; a throw stops the run there. */
  between?: () => Promise<void>;
}

export interface RefreshResult {
  /** The day was finished before: no request and no write. */
  skipped: boolean;
  recent: number;
  soon: number;
  /** The last day of the views; null when this run kept the earlier ones. */
  viewsThrough: string | null;
  requests: number;
}

type NewRow = typeof newRelease.$inferInsert;

/** The most viewed first, films without a count last; a tie by the numeric id. */
export const byViews = (a: { id: string; views7d?: number | null }, b: { id: string; views7d?: number | null }): number => (b.views7d ?? -1) - (a.views7d ?? -1) || byQid(a.id, b.id);

/** Stops a run whose numbers say that a source answered only in part. */
function checkCounts({ releaseFields, readableFields }: Candidates['counts'], found: Record<Guarded, number>, last: Partial<Record<Guarded, number>>): void {
  for (const key of Object.keys(GUARDED) as Guarded[]) {
    const least = Math.max(key in last && (key === 'infobox' || key === 'wikidata') ? 0 : LEAST[key], (last[key] ?? 0) * LEAST_SHARE);
    if (found[key] < least) throw new Error(`Only ${found[key]} ${GUARDED[key]}, and a good run has at least ${Math.ceil(least)}. The last good lists stay.`);
  }
  if (readableFields < releaseFields * READABLE_SHARE) throw new Error(`Only ${readableFields} of ${releaseFields} release fields give a date, and a good run reads at least ${READABLE_SHARE * 100}%. The last good lists stay.`);
}

/** The last day of the 7 that count for every film, or null when the counts give no recent complete week. */
function lastViewDay(counts: ReadonlyArray<Record<string, number>>, today: string): string | null {
  const filmsOn = new Map<string, number>();
  for (const day of counts.flatMap((c) => Object.keys(c))) filmsOn.set(day, (filmsOn.get(day) ?? 0) + 1);
  const common = [...filmsOn].filter(([, n]) => n >= counts.length * VIEW_SHARE).map(([day]) => day).sort().at(-1);
  if (!common || common < addDays(today, -VIEW_MAX_AGE)) return null;
  // Counts that start later would make a part of a week look like a week.
  return filmsOn.has(addDays(common, 1 - VIEW_DAYS)) ? common : null;
}

/** The views of the 7 days that end on `last`; null without a count on any of them. */
function weekViews(counts: Record<string, number>, last: string): number | null {
  const days = Object.entries(counts).filter(([day]) => day > addDays(last, -VIEW_DAYS) && day <= last);
  return days.length > 0 ? days.reduce((sum, [, n]) => sum + n, 0) : null;
}

/** Fills the lists of `day`. A failure throws before the write, and the last good lists stay. */
export async function refreshReleases(db: Db, opts: RefreshOptions): Promise<RefreshResult> {
  const { day, force = false, between = async () => {}, log = () => {} } = opts;
  const step = await readStep(db, STEP);
  const last = (step?.counts ?? {}) as Partial<Record<Guarded, number>> & { day?: string; views_through?: string };
  if (!force && step?.status === 'done' && last.day === day) return { skipped: true, recent: last.recent!, soon: last.soon!, viewsThrough: last.views_through!, requests: 0 };

  if (force) rmSync(opts.cacheDir, { recursive: true, force: true });
  const net = { cacheDir: opts.cacheDir, fetch: opts.fetch, sleep: opts.sleep };
  const wikipedia = createWikipediaClient({ ...net, plotCacheDir: opts.cacheDir });
  const wikidata = createWikidataClient(net);
  const views = createViewsClient(net);

  const { films, counts } = await releaseCandidates({ day, wikipedia, wikidata, log, between });
  const found = { recent: counts.recent, soon: counts.soon, ...counts.dated };
  try {
    checkCounts(counts, found, last);
  } catch (err) {
    // A source answered only in part: kept, its answers would refuse every other run of the day.
    rmSync(opts.cacheDir, { recursive: true, force: true });
    throw err;
  }

  const byDay = new Map<string, Record<string, number>>();
  for (const batch of chunks(films, 50)) {
    for (const [article, days] of await views.viewsByDay(batch.map((f) => f.article), day, VIEW_RESERVE_DAYS)) byDay.set(article, days);
    await between();
  }
  const viewsThrough = lastViewDay([...byDay.values()], day);
  log(viewsThrough ? `releases: views of the ${VIEW_DAYS} days to ${viewsThrough}` : 'releases: no recent complete week of views; the earlier views stay, and a later run today tries again');

  const refreshedAt = new Date();
  await db.transaction(async (tx) => {
    const stored = new Map((await tx.select({ id: newRelease.id, views7d: newRelease.views7d, viewsThrough: newRelease.viewsThrough, firstListedAt: newRelease.firstListedAt }).from(newRelease)).map((r) => [r.id, r]));
    const rows = films.map((film): NewRow => {
      const before = stored.get(film.id);
      const counted = viewsThrough && weekViews(byDay.get(film.article)!, viewsThrough);
      // A film without new views keeps the earlier ones with their day, so late counts never move it out of the first 100.
      const week = typeof counted === 'number' ? { views7d: counted, viewsThrough } : { views7d: before?.views7d ?? null, viewsThrough: before?.viewsThrough ?? null };
      return { ...film, ...week, firstListedAt: film.releaseDate > day ? null : (before?.firstListedAt ?? null), refreshedAt };
    });
    for (const row of rows.filter((r) => r.releaseDate <= day).sort(byViews).slice(0, LIST_CAP)) row.firstListedAt ??= refreshedAt;
    const { id, ...columns } = getTableColumns(newRelease);
    const set = Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, sql`excluded.${sql.identifier(column.name)}`]));
    await tx.insert(newRelease).values(rows).onConflictDoUpdate({ target: id, set });
    await tx.delete(newRelease).where(or(lt(newRelease.releaseDate, recentWindow(day).from), gt(newRelease.releaseDate, soonWindow(day).to)));
    // `done` closes the day; a run without new views leaves it open.
    const views_through = viewsThrough ?? last.views_through;
    await writeStep(tx as unknown as Db, STEP, viewsThrough ? 'done' : 'pending', { counts: { day, ...found, ...(views_through && { views_through }) } });
  });
  rmSync(opts.cacheDir, { recursive: true, force: true });
  return { skipped: false, recent: found.recent, soon: found.soon, viewsThrough, requests: wikipedia.stats.requests + wikidata.stats.requests + views.stats.requests };
}

export const releasesSummary = (day: string, r: RefreshResult): string =>
  r.skipped ? `releases:refresh ${day}: finished before, nothing to do (--force runs it again)` : `releases:refresh ${day}: ${r.recent} new releases, ${r.soon} coming soon, views to ${r.viewsThrough ?? 'an earlier day'}, ${r.requests} requests`;

export interface ReportedRelease extends Omit<typeof newRelease.$inferSelect, 'releases'> {
  releases: ReleaseStatement[];
  list: 'now' | 'soon';
}

/** The films of both lists as they stand after the last run, in the order of views. */
async function writeReport(db: Db, day: string, file: string): Promise<number> {
  const stored = await db.select().from(newRelease);
  const lastRun = Math.max(...stored.map((r) => r.refreshedAt.getTime()));
  const seen = stored.filter((r) => r.refreshedAt.getTime() === lastRun).sort(byViews);
  const list = (name: ReportedRelease['list'], { from, to }: { from: string; to: string }): ReportedRelease[] =>
    seen.filter((r) => r.releaseDate >= from && r.releaseDate <= to).slice(0, LIST_CAP).map((r) => ({ list: name, ...r }));
  const films = [...list('now', recentWindow(day)), ...list('soon', soonWindow(day))];
  writeFileSync(file, `${JSON.stringify({ asOf: day, counts: (await readStep(db, STEP))!.counts, films }, null, 2)}\n`);
  return films.length;
}

/** What the command takes from outside; the network by default. */
export interface CommandDeps extends Pick<ApiOptions, 'fetch' | 'sleep'> {
  log?: (line: string) => void;
}

export async function releasesCommand(args: string[], deps: CommandDeps = {}): Promise<void> {
  const { values } = parseArgs({ args, options: { dir: { type: 'string' }, day: { type: 'string' }, force: { type: 'boolean', default: false }, report: { type: 'string' } } });
  const day = values.day ?? new Date().toISOString().slice(0, 10);
  if (!z.iso.date().safeParse(day).success) throw new Error('--day takes a date, YYYY-MM-DD');
  const log = deps.log ?? ((l: string) => console.log(l));
  const url = values.dir ? `pglite:${values.dir}` : process.env.DATABASE_URL || DEFAULT_DATABASE_URL;
  const dataDir = pgliteDir(url);
  if (dataDir) {
    const server = liveServer(dataDir);
    if (server && values.report) throw new Error(`A server (pid ${server.pid}, port ${server.port}) holds ${dataDir}. Stop it for a report, or pass --dir with a copy of a backup.`);
    if (server) {
      const job = await runServerJob(server, 'new-releases-refresh', { day, force: values.force }, { log, sleep: deps.sleep ?? realSleep });
      if (job.status !== 'done') throw new Error(job.error ?? `The job on the server was ${job.status}.`);
      return;
    }
    await refuseUnmarkedServer(dataDir);
  }
  const { db, close } = await openDb(url);
  try {
    const r = await refreshReleases(db, { day, force: values.force, cacheDir: cacheDir('new-releases'), fetch: deps.fetch, sleep: deps.sleep, log });
    log(releasesSummary(day, r));
    if (values.report) log(`releases: ${await writeReport(db, day, values.report)} listed films in ${values.report}`);
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(() => releasesCommand(process.argv.slice(2), { fetch: fixtureFetchFromEnv() }));
