import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { tagCatalog } from '../../data/axes/zero-shot.ts';
import { placeSignals } from '../../data/derive.ts';
import { embedFilms } from '../../data/embed/embed.ts';
import type { Embedder } from '../../data/embed/model.ts';
import { labelsFor, MAX_RUNTIME, MIN_RUNTIME, upsertFilms } from '../../data/wikidata/ingest.ts';
import { fetchTitle, type FetchedTitle, type TitleClass } from '../../data/wikidata/one-title.ts';
import type { SearchHit } from '../../data/wikidata/search.ts';
import { addGenres, addPeople, upsertSeries } from '../../data/wikidata/series.ts';
import { qidOfArticleUrl } from '../../data/wikipedia/qid.ts';
import { buildText } from '../../data/wikipedia/text.ts';
import type { Db } from '../../db/client.ts';
import { adminTitle, film, tvSeries, type TitleKind } from '../../db/schema.ts';
import type { Runtime } from '../runtime.ts';
import { AdminError } from './http.ts';
import { registerJobKind, startJob, type JobContext, type JobView } from './jobs.ts';
import { cachedWikidata, wikidata, wikidataSearch, wikipedia } from './net.ts';

export const qidSchema = z.string().regex(/^Q\d{1,12}$/, 'expected a Wikidata id such as Q42');
const INPUTS = ['search', 'qid', 'wikipedia_url'] as const;

export const lookupQuery = z
  .object({ q: z.string().trim().min(1).max(200).optional(), qid: qidSchema.optional(), url: z.string().trim().url().max(1000).optional() })
  .strict()
  .refine((p) => [p.q, p.qid, p.url].filter((v) => v != null).length === 1, 'send exactly one of q, qid, url');

export const previewQuery = z.object({ qid: qidSchema }).strict();
export const addBody = z.object({ qid: qidSchema, input: z.enum(INPUTS) }).strict();
export type AddParams = z.infer<typeof addBody>;

/** A warning in `blocking` stops the add; the others are shown and allowed. */
export type PreviewWarning = 'already_in_catalog' | 'season_item' | 'not_a_title' | 'no_article' | 'no_facts' | 'runtime_outside_window';
const BLOCKING: ReadonlySet<PreviewWarning> = new Set(['already_in_catalog', 'season_item', 'not_a_title', 'no_article', 'no_facts']);

export interface TitlePreview {
  id: string;
  kind: TitleClass;
  title: string | null;
  description: string | null;
  year: number | null;
  runtimeMin: number | null;
  seasons: number | null;
  episodes: number | null;
  episodeRuntimeMin: number | null;
  genres: string[];
  /** Directors, then cast, by English label. */
  people: string[];
  article: string | null;
  classLabels: string[];
  warnings: PreviewWarning[];
  addable: boolean;
}

const lookupFailed = (err: unknown) => new AdminError(502, 'lookup_failed', `Wikidata or Wikipedia did not answer: ${err instanceof Error ? err.message : String(err)}`);

async function network<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw err instanceof AdminError ? err : lookupFailed(err);
  }
}

/** Wikidata name search, or the item of a Q-id or an English Wikipedia URL. Live requests, no cache. */
export async function lookup(p: z.infer<typeof lookupQuery>): Promise<{ results: SearchHit[] }> {
  return network(async () => {
    if (p.q != null) return { results: await wikidataSearch().search(p.q) };
    const qid = p.qid ?? (await qidOfArticleUrl(wikipedia(), p.url!));
    if (!qid) return { results: [] };
    return { results: (await wikidataSearch().search(qid, 5)).filter((h) => h.id === qid) };
  });
}

async function inCatalog(db: Db, qid: string): Promise<TitleKind | null> {
  const res = await db.execute<{ kind: TitleKind }>(sql`
    select 'film' as kind from ${film} where id = ${qid} union all select 'series' from ${tvSeries} where id = ${qid} limit 1`);
  return res.rows[0]?.kind ?? null;
}

function warningsOf(t: FetchedTitle, existing: boolean): PreviewWarning[] {
  const w: PreviewWarning[] = [];
  if (existing) w.push('already_in_catalog');
  if (t.kind === 'season') w.push('season_item');
  if (t.kind === 'other') w.push('not_a_title');
  if (!t.enwikiTitle) w.push('no_article');
  else if ((t.kind === 'film' && !t.film) || (t.kind === 'series' && !t.series)) w.push('no_facts');
  const runtime = t.film?.runtimeMin;
  if (t.film && (runtime == null || runtime < MIN_RUNTIME || runtime > MAX_RUNTIME)) w.push('runtime_outside_window');
  return w;
}

/** The facts that adding `qid` would store, with every warning. Live requests for the facts. */
export async function previewTitle(rt: Runtime, qid: string): Promise<TitlePreview> {
  const existing = (await inCatalog(rt.db, qid)) != null;
  return network(async () => {
    const t = await fetchTitle(wikidata(null), cachedWikidata(), qid, new Date());
    const row = t.film ?? t.series;
    const peopleIds = [...(t.film?.directorQids ?? []), ...(row?.castQids ?? [])];
    const names = await labelsFor(cachedWikidata(), [...new Set(peopleIds)]);
    const warnings = warningsOf(t, existing);
    return {
      id: qid,
      kind: t.kind,
      title: row?.title ?? t.enwikiTitle,
      description: row?.description ?? null,
      year: t.film?.year ?? t.series?.startYear ?? null,
      runtimeMin: t.film?.runtimeMin ?? null,
      seasons: t.series?.seasons ?? null,
      episodes: t.series?.episodes ?? null,
      episodeRuntimeMin: t.series?.episodeRuntimeMin ?? null,
      genres: row?.genreBuckets ?? [],
      people: [...new Set(peopleIds)].flatMap((id) => names.get(id) ?? []),
      article: t.enwikiTitle ? `https://en.wikipedia.org/wiki/${encodeURIComponent(t.enwikiTitle.replace(/ /g, '_'))}` : null,
      classLabels: t.classLabels,
      warnings,
      addable: !warnings.some((w) => BLOCKING.has(w)),
    };
  });
}

/** Starts the `add-title` job; a title already stored answers 409 `already_in_catalog`. */
export async function addTitle(rt: Runtime, body: AddParams): Promise<JobView> {
  const kind = await inCatalog(rt.db, body.qid);
  if (kind) throw new AdminError(409, 'already_in_catalog', `${body.qid} is already in the catalog.`, { kind });
  return startJob(rt, 'add-title', body);
}

const REFUSALS: Partial<Record<PreviewWarning, (t: FetchedTitle) => string>> = {
  season_item: (t) => `${t.id} is a season item; add the series instead.`,
  not_a_title: (t) => `${t.id} is not a film (live-action, animated or anime) or a series (${t.classLabels.join(', ') || 'no class'}).`,
  no_article: (t) => `${t.id} has no English Wikipedia article.`,
  no_facts: (t) => `Wikidata returned no facts for ${t.id}.`,
};

async function embedderOrNull(ctx: JobContext): Promise<Embedder | null> {
  try {
    return await ctx.rt.embedder();
  } catch {
    return null;
  }
}

/**
 * Ingests one film or series in the running server, the way the batch steps do: facts, people
 * and genre labels, then for a film its plot text, vector and mood axes, placed against the
 * stored catalog so no other title moves. A failure removes the half-added title and its marker.
 */
export async function ingestTitle(ctx: JobContext, { qid, input }: AddParams): Promise<Record<string, unknown>> {
  const { db } = ctx.rt;
  const log = (l: string) => ctx.log(l);
  ctx.progress('facts', 0, 4);
  if (await inCatalog(db, qid)) throw new Error(`${qid} is already in the catalog.`);
  const t = await fetchTitle(wikidata(null), cachedWikidata(), qid, new Date());
  const refusal = warningsOf(t, false).find((w) => REFUSALS[w]);
  if (refusal) throw new Error(REFUSALS[refusal]!(t));
  const names = cachedWikidata();
  let embedded: boolean | null = null;
  const kind: TitleKind = t.series ? 'series' : 'film';
  // The "added" marker goes in first: if the server stops mid-ingest, the half-added title is still
  // known as added (the evaluation leaves it out, the admin lists it) and can be deleted.
  await db.insert(adminTitle).values({ kind, titleId: qid, input }).onConflictDoUpdate({ target: [adminTitle.kind, adminTitle.titleId], set: { input } });
  try {
    if (t.series) {
      await upsertSeries(db, [t.series]);
      await addPeople(db, names, [t.series]);
      await addGenres(db, names, [t.series], t.closure);
      log(`facts: ${t.series.title} (series, ${t.series.startYear ?? 'no year'})`);
    } else {
      const row = t.film!;
      embedded = false;
      await upsertFilms(db, [row]);
      await addPeople(db, names, [row]);
      await addGenres(db, names, [row], t.closure);
      log(`facts: ${row.title} (${row.year ?? 'no year'}, ${row.runtimeMin ?? '?'} min)`);
      ctx.progress('text', 1, 4);
      const wp = wikipedia();
      const plot = await wp.plot(row.enwikiTitle!);
      await buildText(db, wp, { ids: [qid] });
      log(`text: lead${plot?.plot ? ' and plot section' : ''} from Wikipedia`);
      ctx.progress('vector', 2, 4);
      const embedder = await embedderOrNull(ctx);
      embedded = embedder != null;
      if (embedder) {
        await embedFilms(db, embedder, { ids: [qid] });
        await ctx.yieldToLoop();
        await tagCatalog(db, embedder, { ids: [qid] });
        log('vector and mood axes: placed against the catalog');
      } else {
        log('vector: the embedding model is not available; run "Embed pending titles" to add this film to the picks');
      }
      ctx.progress('signals', 3, 4);
      await placeSignals(db, [qid]);
    }
    // The last step that can see a cancel: after it the title is in the catalog and the job is done.
    ctx.progress('done', 4, 4);
  } catch (err) {
    if (t.series) await db.delete(tvSeries).where(eq(tvSeries.id, qid));
    else await db.delete(film).where(eq(film.id, qid));
    await db.delete(adminTitle).where(eq(adminTitle.titleId, qid));
    throw err;
  } finally {
    ctx.rt.invalidateIndex();
  }
  return { kind, id: qid, title: (t.series ?? t.film)!.title, embedded };
}

export function registerAddTitleJob(): void {
  registerJobKind('add-title', { label: 'Add a title', params: addBody, needsModel: false, network: true, changesCatalog: true, run: ingestTitle });
}
