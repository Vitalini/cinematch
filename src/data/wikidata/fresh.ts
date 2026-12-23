/**
 * The fresh lane: films of the last 24 months that people read about now, on top of the sitelink
 * selection. Wikidata gives the films, the English Wikipedia article views choose among them.
 *
 *   npm run fresh:refresh                                  # network: adds films to the catalogue
 *   npm run fresh:refresh -- --dir <folder> --day 2026-12-22
 *   npm run fresh:refresh -- --floor-report                # quantiles of the stored fresh films
 *   npm run fresh:refresh -- --coverage-report 2026-11     # the month's most read films that are missing
 *
 * The films are added in chunks through `addFilms`. A stopped run is run again with the same
 * command: stored films stay, the answers of the same day come from the cache, and the daily cap
 * counts the films that day already added. The reports write nothing.
 *
 * While a server holds the data folder, the command runs the refresh as an admin job there and
 * prints its log. It exits with 2 when the admin of that server is not open to it.
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { and, between as inRange, eq } from 'drizzle-orm';
import { z } from 'zod';
import { isMain, runCli } from '../../cli.ts';
import { DEFAULT_DATABASE_URL, openDb, pgliteDir, type Db } from '../../db/client.ts';
import { film } from '../../db/schema.ts';
import { liveServer } from '../../db/server-marker.ts';
import { freshWindow, isFresh, yearOnly } from '../../engine/fresh.ts';
import { applyTags, parseTagFile, readTagFile } from '../axes/tagfile.ts';
import { cacheDir } from '../cache-root.ts';
import { getEmbedder, type Embedder } from '../embed/model.ts';
import { fixtureFetchFromEnv } from '../fixture-fetch.ts';
import { realSleep } from '../http-cache.ts';
import { runServerJob } from '../server-job.ts';
import { createWikipediaClient, type ApiOptions, type WikipediaClient } from '../wikipedia/client.ts';
import { createViewsClient, type ArticleViews, type ViewsClient } from '../wikipedia/views.ts';
import { createWikidataClient, type WikidataClient } from './client.ts';
import { addFilms } from './extra.ts';
import { checkedClosure, chunks, MAX_RUNTIME, MIN_RUNTIME } from './ingest.ts';
import { byQid, parseReleased, parseReleaseDates, preciseDateIn, releasedQuery, releaseDatesQuery, type ReleasedFilm } from './queries.ts';

export const STEP = 'fresh';
/**
 * The 30-day views a film needs to enter: the median of the stored fresh films, rounded to the
 * nearest 1,000 (`--floor-report`). Measured once, on 2026-12-23, over 226 films: 53,863. Later
 * refreshes do not measure it again.
 */
export const VIEWS_FLOOR = 54_000;
/** At most this many films enter per refresh day, the most viewed first. */
export const DAILY_CAP = 300;

export interface FreshSources {
  /** The day of the refresh, `YYYY-MM-DD`. */
  day: string;
  wikidata: WikidataClient;
  views: ViewsClient;
  /** The 30-day views a film needs; `VIEWS_FLOOR` by default. */
  floor?: number;
  log?: (line: string) => void;
  /** Runs between requests and between chunks; a throw stops the run there. */
  between?: () => Promise<void>;
}

export interface RefreshOptions extends FreshSources {
  wikipedia: WikipediaClient;
  embedder: Embedder;
  chunk?: number;
}

export interface RefreshResult {
  added: number;
  /** Films that earlier runs of the same day added; they count for the daily cap. */
  addedEarlier: number;
  /** Stored films whose 1 January became a more precise date. */
  redated: number;
  /** Fresh films that were stored before this run, with and without a record of views. */
  withViews: number;
  withoutViews: number;
  /** Fresh films with a label and a fitting runtime that were not stored, and how many reach the floor. */
  candidates: number;
  aboveFloor: number;
  derived: boolean;
}

/** The refresh day is part of every query, and so of its cache key: another day asks again. */
const forDay = (client: WikidataClient, day: string): WikidataClient => ({ stats: client.stats, query: (q) => client.query(`# refresh day ${day}\n${q}`) });

/** Refuses a refresh on a cut genre answer; it runs before the first film is added. */
export const checkFreshClosure = (wikidata: WikidataClient, day: string) => checkedClosure(forDay(wikidata, day));

/** The months that [from, to] touches, each as [first day, first day of the next month). */
function months(from: string, to: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const next = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  for (let start = next.toISOString().slice(0, 10); start <= to; start = out.at(-1)![1]) {
    next.setUTCMonth(next.getUTCMonth() + 1);
    out.push([start, next.toISOString().slice(0, 10)]);
  }
  return out;
}

/** The fresh films on Wikidata with an English article, by month of release. */
async function releasedFilms({ day, wikidata, between }: FreshSources): Promise<ReleasedFilm[]> {
  const { from, to } = freshWindow(day);
  const byId = new Map<string, ReleasedFilm>();
  for (const [start, end] of months(from, to)) {
    // A film dated 1 January is never fresh, and the many films known only to the year are dated so.
    const first = yearOnly(start) ? start.replace(/1$/, '2') : start;
    for (const f of parseReleased(await forDay(wikidata, day).query(releasedQuery(first, end)))) byId.set(f.id, f);
    await between?.();
  }
  return [...byId.values()].filter((f) => isFresh(f.releaseDate, day));
}

/** Why a released film can never enter, or null. */
function refusal(f: ReleasedFilm): string | null {
  if (f.runtimeMin == null) return 'no runtime on Wikidata';
  if (f.runtimeMin < MIN_RUNTIME || f.runtimeMin > MAX_RUNTIME) return `a runtime of ${f.runtimeMin} minutes`;
  return f.labelled ? null : 'no English label';
}

interface StoredFresh {
  films: Array<{ id: string; enwikiTitle: string | null }>;
  /** Films stored with 1 January whose year has a more precise date on Wikidata. */
  redated: Array<{ id: string; releaseDate: string }>;
}

/** The stored fresh films, read with their more precise dates; nothing is written. */
async function storedFresh(db: Db, { day, wikidata }: FreshSources): Promise<StoredFresh> {
  const { from, to } = freshWindow(day);
  const rows = await db
    .select({ id: film.id, enwikiTitle: film.enwikiTitle, releaseDate: film.releaseDate })
    .from(film)
    .where(inRange(film.releaseDate, `${from.slice(0, 4)}-01-01`, to))
    .orderBy(film.id);
  const releaseDate = new Map(rows.map((r) => [r.id, r.releaseDate!]));
  const redated: StoredFresh['redated'] = [];
  for (const part of chunks(rows.filter((r) => yearOnly(r.releaseDate!)))) {
    const found = parseReleaseDates(await forDay(wikidata, day).query(releaseDatesQuery(part.map((r) => r.id))));
    for (const { id } of part) {
      const dates = found.get(id);
      const precise = dates && preciseDateIn(dates, releaseDate.get(id)!.slice(0, 4));
      if (!precise || yearOnly(precise)) continue;
      redated.push({ id, releaseDate: precise });
      releaseDate.set(id, precise);
    }
  }
  return { films: rows.filter((r) => isFresh(releaseDate.get(r.id)!, day)), redated };
}

/** The views of the articles of `films`, by film id; only films with a record. */
async function viewsOf(films: ReadonlyArray<{ id: string; enwikiTitle: string | null }>, { day, views, between }: FreshSources): Promise<Map<string, { views30d: number; viewsDay: string }>> {
  const out = new Map<string, { views30d: number; viewsDay: string }>();
  for (const part of chunks(films.flatMap((f) => (f.enwikiTitle ? [{ id: f.id, title: f.enwikiTitle }] : [])))) {
    const found: Map<string, ArticleViews> = await views.views(part.map((f) => f.title), day);
    for (const { id, title } of part) {
      const v = found.get(title);
      if (v?.views != null) out.set(id, { views30d: v.views, viewsDay: v.day! });
    }
    await between?.();
  }
  return out;
}

const storedIds = async (db: Db) => new Set((await db.select({ id: film.id }).from(film)).map((r) => r.id));

/**
 * Adds the most read fresh films that the catalogue does not hold, and stores the views of the
 * fresh films it holds. A film that the main build stored keeps its null lane. A second run on the
 * same day adds nothing and does not derive.
 */
export async function refreshFresh(db: Db, opts: RefreshOptions): Promise<RefreshResult> {
  const { day, wikidata, floor = VIEWS_FLOOR } = opts;
  const log = opts.log ?? (() => {});

  const stored = await storedFresh(db, opts);
  const storedViews = await viewsOf(stored.films, opts);
  await db.transaction(async (tx) => {
    for (const { id, releaseDate } of stored.redated) await tx.update(film).set({ releaseDate }).where(eq(film.id, id));
    for (const [id, v] of storedViews) await tx.update(film).set(v).where(eq(film.id, id));
  });
  log(`fresh: ${storedViews.size} stored fresh films with views, ${stored.films.length - storedViews.size} without a record, ${stored.redated.length} with a more precise date`);

  const known = await storedIds(db);
  const candidates = new Map((await releasedFilms(opts)).filter((f) => !known.has(f.id) && refusal(f) === null).map((f) => [f.id, f]));
  const views = await viewsOf([...candidates.values()], opts);
  const aboveFloor = [...views]
    .filter(([, v]) => v.views30d >= floor)
    .sort(([a, x], [b, y]) => y.views30d - x.views30d || byQid(a, b))
    .map(([id]) => id);
  const addedAt = new Date(`${day}T00:00:00Z`);
  const addedEarlier = await db.$count(film, and(eq(film.lane, 'fresh'), eq(film.addedAt, addedAt)));
  const admitted = aboveFloor.slice(0, Math.max(0, DAILY_CAP - addedEarlier));
  log(`fresh: ${candidates.size} candidates, ${aboveFloor.length} at or above ${floor} views, ${admitted.length} to add`);

  const tags = parseTagFile(readTagFile() ?? '');
  const { added, derived } = await addFilms(db, admitted, {
    pipeline: 'full',
    step: STEP,
    wikidata: forDay(wikidata, day),
    wikipedia: opts.wikipedia,
    embedder: opts.embedder,
    chunk: opts.chunk,
    log,
    between: opts.between,
    async onWritten(tx, ids) {
      for (const id of ids) await tx.update(film).set({ lane: 'fresh', addedAt, releaseDate: candidates.get(id)!.releaseDate, ...views.get(id)! }).where(eq(film.id, id));
      const written = new Set(ids);
      await applyTags(tx, tags.filter((t) => written.has(t.id)));
    },
  });
  return { added, addedEarlier, redated: stored.redated.length, withViews: storedViews.size, withoutViews: stored.films.length - storedViews.size, candidates: candidates.size, aboveFloor: aboveFloor.length, derived };
}

/** The value at `q` (0 to 1) of ascending values, between two neighbours when it falls between them. */
function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const low = sorted[Math.floor(at)]!;
  return low + (sorted[Math.ceil(at)]! - low) * (at % 1);
}

/** The spread of the 30-day views of the stored fresh films, without a title, and the floor it gives. */
export async function floorReport(db: Db, sources: FreshSources): Promise<string[]> {
  const { films } = await storedFresh(db, sources);
  const views = [...(await viewsOf(films, sources)).values()].map((v) => v.views30d).sort((a, b) => a - b);
  const lines = [`floor report ${sources.day}: ${films.length} stored fresh films, ${views.length} with views`];
  if (views.length === 0) return lines;
  const at = (q: number) => Math.round(quantile(views, q));
  return [...lines, `min ${at(0)}, p10 ${at(0.1)}, p25 ${at(0.25)}, median ${at(0.5)}, p75 ${at(0.75)}, p90 ${at(0.9)}, max ${at(1)}`, `median to the nearest 1,000: ${Math.round(quantile(views, 0.5) / 1000) * 1000}`];
}

/** The fresh films among the month's 1,000 most viewed articles that the catalogue does not hold, with the reason. */
export async function coverageReport(db: Db, month: string, sources: FreshSources): Promise<string[]> {
  const { floor = VIEWS_FLOOR } = sources;
  const byTitle = new Map((await releasedFilms(sources)).map((f) => [f.enwikiTitle, f]));
  const top = (await sources.views.top(month)).flatMap((title) => byTitle.get(title) ?? []);
  const known = await storedIds(db);
  const missing = top.filter((f) => !known.has(f.id));
  const views = await viewsOf(missing, sources);
  const reason = (f: ReleasedFilm) => {
    const n = views.get(f.id)?.views30d;
    return refusal(f) ?? (n == null ? 'no record of views' : n < floor ? `${n} views, below ${floor}` : `${n} views, not added yet`);
  };
  return [`coverage ${month}: ${top.length} fresh films among the most viewed articles, ${missing.length} missing`, ...missing.map((f) => `missing: ${f.enwikiTitle} (${f.id}): ${reason(f)}`)];
}

export const freshSummary = (day: string, r: RefreshResult): string => `fresh:refresh ${day}: ${r.added} added, ${r.addedEarlier} added earlier that day, derive ${r.derived ? 'done' : 'skipped'}`;

const DEFAULT_PORT = 4310;

/** Stops before the default folder opens when a server without a marker (an older version) answers on the default port. */
async function refuseUnmarkedServer(dataDir: string): Promise<void> {
  if (resolve(dataDir) !== resolve(pgliteDir(DEFAULT_DATABASE_URL)!)) return;
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const answers = await fetch(`http://127.0.0.1:${port}/api/v1/health`, { signal: AbortSignal.timeout(10_000) }).then(
    (res) => res.status !== 404,
    // A server too busy to answer in time is still a server.
    (err: unknown) => (err as Error).name === 'TimeoutError',
  );
  if (answers) throw new Error(`A server answers on port ${port}, and ${dataDir} has no marker of a running server. It may hold the folder, which takes one process at a time. Stop that server, or start it again on this version, and run the command again.`);
}

/** What the command takes from outside; the network, the model and the measured floor by default. */
export interface CommandDeps extends Pick<ApiOptions, 'fetch' | 'sleep'> {
  embedder?: Embedder;
  floor?: number;
  log?: (line: string) => void;
}

export async function freshCommand(args: string[], deps: CommandDeps = {}): Promise<void> {
  const { values } = parseArgs({ args, options: { dir: { type: 'string' }, day: { type: 'string' }, 'floor-report': { type: 'boolean' }, 'coverage-report': { type: 'string' } } });
  const day = values.day ?? new Date().toISOString().slice(0, 10);
  if (!z.iso.date().safeParse(day).success) throw new Error('--day takes a date, YYYY-MM-DD');
  const month = values['coverage-report'];
  if (month != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('--coverage-report takes a month, YYYY-MM');

  const log = deps.log ?? ((l: string) => console.log(l));
  const net = { fetch: deps.fetch, sleep: deps.sleep };
  const wikidata = createWikidataClient({ cacheDir: cacheDir('wikidata'), ...net });
  const views = createViewsClient({ cacheDir: cacheDir('wikipedia-views'), ...net });
  const sources: FreshSources = { day, wikidata, views, floor: deps.floor, log };
  const again = ['npm run fresh:refresh --', ...args, ...(values.day ? [] : ['--day', day])].join(' ');
  const stopped = (message: string, cause?: unknown) => new Error(`${message}\nThe catalogue holds every finished chunk. To resume: ${again}`, { cause });
  const report = values['floor-report'] || month != null;

  const url = values.dir ? `pglite:${values.dir}` : process.env.DATABASE_URL || DEFAULT_DATABASE_URL;
  const dataDir = pgliteDir(url);
  if (dataDir) {
    const server = liveServer(dataDir);
    if (server && report) throw new Error(`A server (pid ${server.pid}, port ${server.port}) holds ${dataDir}. Stop it for a report, or pass --dir with a copy of a backup.`);
    if (server) {
      const job = await runServerJob(server, 'fresh-refresh', { day }, { log, sleep: deps.sleep ?? realSleep });
      if (job.status !== 'done') throw stopped(job.error ?? `The job on the server was ${job.status}.`);
      return;
    }
    await refuseUnmarkedServer(dataDir);
  }
  const { db, close } = await openDb(url);
  try {
    if (report) {
      const lines = month != null ? await coverageReport(db, month, sources) : await floorReport(db, sources);
      lines.forEach(log);
      return;
    }
    await checkFreshClosure(wikidata, day);
    const wikipedia = createWikipediaClient({ cacheDir: cacheDir('wikipedia'), plotCacheDir: cacheDir('wikipedia-plot'), ...net });
    const r = await refreshFresh(db, { ...sources, wikipedia, embedder: deps.embedder ?? (await getEmbedder()) });
    log(
      `${freshSummary(day, r)}; ${wikidata.stats.requests} Wikidata and ${wikipedia.stats.requests + views.stats.requests} Wikipedia requests`,
    );
  } catch (err) {
    throw stopped(err instanceof Error ? err.message : String(err), err);
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(() => freshCommand(process.argv.slice(2), { fetch: fixtureFetchFromEnv() }));
