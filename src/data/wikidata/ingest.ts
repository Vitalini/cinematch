import { and, count, isNull, notInArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { film, genre, person } from '../../db/schema.ts';
import { excludedSet } from '../../db/upsert.ts';
import { minAgeFor } from '../film-facts.ts';
import { genreKinds } from '../kinds.ts';
import { fmt, progress, writeStep } from '../setup-state.ts';
import { QueryTimeoutError, type WikidataClient } from './client.ts';
import { bucketsFor, filmGenres, GENRE_BUCKETS, GENRE_ROOTS, LIVE_ACTION_ANIMATED, type GenreBucket } from './genres.ts';
import {
  animatedQuery,
  awardsQuery,
  coreQuery,
  genreClosureQuery,
  labelsQuery,
  originQuery,
  parseAwards,
  parseCore,
  parseLabels,
  parsePool,
  parseRelations,
  parseReviews,
  poolQuery,
  relationsQuery,
  REVIEWER_LABELS,
  reviewsQuery,
  byQid,
  type PoolEntry,
} from './queries.ts';
import { parseOrigins } from './origin-table.ts';

export const STEP = 'ingest';
export const MIN_RUNTIME = 60;
export const MAX_RUNTIME = 300;
export const FIRST_YEAR = 1920;
const DETAIL_BATCH = 500;

export interface IngestOptions {
  target: number;
  fromYear?: number;
  /** Exclusive upper bound; defaults to next year. */
  toYear?: number;
  windowYears?: number;
  /**
   * Removes stored films that fall outside this selection. Off by default: golden labels and
   * reactions are keyed to stored films, so a re-run with another target only adds films.
   */
  prune?: boolean;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface IngestResult {
  films: number;
  pool: number;
  poolSeconds: number;
  detailSeconds: number;
  catalogVersion: string;
}

type FilmRow = typeof film.$inferInsert;

/**
 * Builds the film catalog from WDQS: scans the pool by release-year windows, keeps films by
 * sitelinks (ties by QID), fetches details in batches and writes them. Stored films outside
 * the new selection stay unless `prune` is set.
 */
export async function ingest(db: Db, client: WikidataClient, opts: IngestOptions): Promise<IngestResult> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const fromYear = opts.fromYear ?? FIRST_YEAR;
  const toYear = opts.toYear ?? now().getUTCFullYear() + 1;
  const catalogVersion = `wd-${now().toISOString().slice(0, 10)}`;
  const counts = { target: opts.target };

  await writeStep(db, STEP, 'running', { counts });
  await checkReviewers(client);

  // 1. Pool.
  const poolStart = Date.now();
  const pool = new Map<string, PoolEntry>();
  const windows = yearWindows(fromYear, toYear, opts.windowYears ?? 10);
  let windowsDone = 0;
  for (const [from, to] of windows) {
    for (const e of await poolWindow(client, from, to, log)) {
      const prev = pool.get(e.id);
      if (!prev || e.runtimeMin < prev.runtimeMin) pool.set(e.id, e);
    }
    windowsDone++;
    log(progress('ingest pool windows', windowsDone, windows.length, poolStart) + `, ${pool.size} films so far`);
    await writeStep(db, STEP, 'running', { counts, cursor: { phase: 'pool', windowsDone } });
  }
  const ranked = [...pool.values()]
    .filter((e) => e.runtimeMin >= MIN_RUNTIME && e.runtimeMin <= MAX_RUNTIME)
    .sort((a, b) => b.sitelinks - a.sitelinks || byQid(a.id, b.id));
  const poolSeconds = (Date.now() - poolStart) / 1000;
  log(`ingest pool: ${ranked.length} eligible films in ${fmt(poolSeconds)}`);

  // 2. Genre closure, so every row is complete when written.
  const closure = await genreClosure(client);

  // 3. Details in batches until the target is reached.
  const detailStart = Date.now();
  const kept: FilmRow[] = [];
  let next = 0;
  while (kept.length < opts.target && next < ranked.length) {
    const need = opts.target - kept.length;
    const batch = ranked.slice(next, next + Math.min(DETAIL_BATCH, Math.max(50, Math.ceil(need * 1.05))));
    next += batch.length;
    const rows = (await detailRows(client, batch, closure, now(), catalogVersion))
      .filter((r) => r.year != null && r.year >= fromYear)
      .slice(0, need);
    await upsertFilms(db, rows);
    kept.push(...rows);
    await writeStep(db, STEP, 'running', { counts, cursor: { phase: 'detail', next, kept: kept.length } });
    if (kept.length >= 200) log(progress('ingest details', kept.length, opts.target, detailStart));
  }

  // 4. Labels for people and genres.
  await writePeople(db, client, kept);
  await writeGenres(db, client, kept, closure);

  // 5. Films outside this selection: dropped only on request. The fresh films came from another
  // selection (`fresh:refresh`), so this one says nothing about them.
  const keptIds = kept.map((r) => r.id);
  const outsideSelection = and(isNull(film.lane), keptIds.length > 0 ? notInArray(film.id, keptIds) : undefined);
  if (opts.prune) {
    await db.delete(film).where(outsideSelection);
  } else {
    const [outside] = await db.select({ n: count() }).from(film).where(outsideSelection);
    if (outside!.n > 0) log(`ingest: kept ${outside!.n} stored films outside this selection (prune removes them)`);
  }

  const missing = missingProperties(kept);
  if (missing.length > 0) {
    await writeStep(db, STEP, 'failed', { counts });
    throw new Error(`Wikidata returned nothing for: ${missing.join(', ')}`);
  }

  const detailSeconds = (Date.now() - detailStart) / 1000;
  const result = { films: kept.length, pool: ranked.length, poolSeconds, detailSeconds, catalogVersion };
  await writeStep(db, STEP, 'done', {
    counts: {
      ...counts,
      films: kept.length,
      pool: ranked.length,
      pool_seconds: Math.round(poolSeconds),
      detail_seconds: Math.round(detailSeconds),
      catalog_version: catalogVersion,
    },
  });
  return result;
}

export function yearWindows(from: number, to: number, size: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let y = from; y < to; y += size) out.push([y, Math.min(y + size, to)]);
  return out;
}

/** One pool window; a window that hits the server deadline is split in half and retried. */
async function poolWindow(client: WikidataClient, from: number, to: number, log: (l: string) => void): Promise<PoolEntry[]> {
  try {
    return parsePool(await client.query(poolQuery(from, to)));
  } catch (err) {
    if (!(err instanceof QueryTimeoutError) || to - from <= 1) throw err;
    const mid = from + Math.floor((to - from) / 2);
    log(`ingest pool: ${from}-${to - 1} timed out, splitting at ${mid}`);
    return [...(await poolWindow(client, from, mid, log)), ...(await poolWindow(client, mid, to, log))];
  }
}

async function checkReviewers(client: WikidataClient): Promise<void> {
  const labels = parseLabels(await client.query(labelsQuery(Object.keys(REVIEWER_LABELS))));
  for (const [qid, expected] of Object.entries(REVIEWER_LABELS)) {
    if (labels.get(qid) !== expected) {
      throw new Error(`Reviewer item ${qid} is labelled "${labels.get(qid) ?? ''}", expected "${expected}"`);
    }
  }
}

const FILM_ROOTS: Array<[GenreBucket, readonly string[]]> = GENRE_BUCKETS.map((b) => [b, GENRE_ROOTS[b]]);

/** A film genre closure from Wikidata has about 440 genres; far fewer means the cache holds recorded test answers. */
export const MIN_CLOSURE_GENRES = 200;

/** The film genre closure, refused when it is too small to be real; the build steps call it before they start. */
export async function checkedClosure(client: WikidataClient): Promise<Map<string, Set<GenreBucket>>> {
  const closure = await genreClosure(client);
  if (closure.size < MIN_CLOSURE_GENRES) throw new Error(`the genre closure has ${closure.size} genres, fewer than ${MIN_CLOSURE_GENRES}: the Wikidata cache holds recorded test answers; use a clean cache`);
  return closure;
}

/** Maps every genre item at or below a root to the buckets it reaches; live-action/animated reaches no `animation`. */
export async function genreClosure(
  client: WikidataClient,
  rootsByBucket: ReadonlyArray<readonly [GenreBucket, readonly string[]]> = FILM_ROOTS,
): Promise<Map<string, Set<GenreBucket>>> {
  const roots = new Map(rootsByBucket.flatMap(([b, qids]) => qids.map((q) => [q, b] as const)));
  const rows = await client.query(genreClosureQuery([...roots.keys()]));
  const out = new Map<string, Set<GenreBucket>>();
  for (const r of rows) {
    const bucket = roots.get(r.root!);
    if (!bucket) continue;
    const set = out.get(r.genre!) ?? new Set();
    set.add(bucket);
    out.set(r.genre!, set);
  }
  out.get(LIVE_ACTION_ANIMATED)?.delete('animation');
  if (out.get(LIVE_ACTION_ANIMATED)?.size === 0) out.delete(LIVE_ACTION_ANIMATED);
  return out;
}

export async function detailRows(
  client: WikidataClient,
  batch: PoolEntry[],
  closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>,
  fetchedAt: Date,
  catalogVersion: string,
): Promise<FilmRow[]> {
  const qids = batch.map((e) => e.id);
  const core = parseCore(await client.query(coreQuery(qids)));
  const animated = new Set((await client.query(animatedQuery(qids))).map((r) => r.film!));
  const relations = parseRelations(await client.query(relationsQuery(qids)));
  const awards = parseAwards(await client.query(awardsQuery(qids)));
  const reviews = parseReviews(await client.query(reviewsQuery(qids)));
  const origins = parseOrigins(await client.query(originQuery(qids)), qids);

  const rows: FilmRow[] = [];
  for (const e of batch) {
    const c = core.get(e.id);
    if (!c) continue;
    const rel = relations.get(e.id);
    rows.push({
      id: e.id,
      title: c.title ?? e.enwikiTitle,
      description: c.description,
      enwikiTitle: e.enwikiTitle,
      year: c.year,
      releaseDate: c.releaseDate,
      runtimeMin: e.runtimeMin,
      genreQids: rel?.genreQids ?? [],
      ...filmGenres(rel?.genreQids ?? [], closure, animated.has(e.id)),
      kindBuckets: genreKinds(rel?.genreQids ?? [], animated.has(e.id)),
      directorQids: rel?.directorQids ?? [],
      castQids: rel?.castQids ?? [],
      seriesQid: rel?.seriesQid ?? null,
      franchiseQid: rel?.franchiseQid ?? null,
      mpaRating: c.mpaRating,
      minAge: minAgeFor(c.mpaRating),
      imdbId: c.imdbId,
      tmdbId: c.tmdbId,
      sitelinks: e.sitelinks,
      awardWins: awards.get(e.id)?.wins ?? 0,
      awardNoms: awards.get(e.id)?.noms ?? 0,
      criticScores: reviews.get(e.id) ?? [],
      ...origins.get(e.id)!,
      wdRevid: c.wdRevid,
      fetchedAt,
      catalogVersion,
    });
  }
  return rows;
}

/**
 * The release date an upsert leaves. The core query gives the earliest date, and a date known only by
 * its year is 1 January. Such a date never replaces the precise one of the same year that a refresh of
 * the fresh films stored: the film would lose its Fresh mark.
 */
const keptReleaseDate = sql`case when to_char(excluded.release_date, 'MM-DD') = '01-01' and date_trunc('year', ${film.releaseDate}) = excluded.release_date then ${film.releaseDate} else excluded.release_date end`;

export async function upsertFilms(db: Db, rows: FilmRow[]): Promise<void> {
  if (rows.length === 0) return;
  const set = excludedSet(film, Object.keys(rows[0]!).filter((k) => k !== 'id') as Array<keyof FilmRow & string>);
  await db
    .insert(film)
    .values(rows)
    .onConflictDoUpdate({ target: film.id, set: { ...set, ...('releaseDate' in set && { releaseDate: keptReleaseDate }) } });
}

export async function labelsFor(client: WikidataClient, qids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const part of chunks(qids)) {
    for (const [k, v] of await labelChunk(client, part)) out.set(k, v);
  }
  return out;
}

/** One label lookup; a lookup that hits the server deadline is split in half and retried. */
async function labelChunk(client: WikidataClient, qids: string[]): Promise<Map<string, string>> {
  try {
    return parseLabels(await client.query(labelsQuery(qids)));
  } catch (err) {
    if (!(err instanceof QueryTimeoutError) || qids.length <= 1) throw err;
    const mid = Math.ceil(qids.length / 2);
    return new Map([...(await labelChunk(client, qids.slice(0, mid))), ...(await labelChunk(client, qids.slice(mid)))]);
  }
}

export async function writePeople(db: Db, client: WikidataClient, rows: FilmRow[]): Promise<void> {
  const ids = [...new Set(rows.flatMap((r) => [...(r.directorQids ?? []), ...(r.castQids ?? [])]))].sort(byQid);
  const labels = await labelsFor(client, ids);
  const values = [...labels].map(([id, name]) => ({ id, name }));
  for (const part of chunks(values)) {
    await db
      .insert(person)
      .values(part)
      .onConflictDoUpdate({ target: person.id, set: excludedSet(person, ['name']) });
  }
}

export async function writeGenres(
  db: Db,
  client: WikidataClient,
  rows: FilmRow[],
  closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>,
): Promise<void> {
  const ids = [...new Set(rows.flatMap((r) => r.genreQids ?? []))].sort(byQid);
  const labels = await labelsFor(client, ids);
  const values = ids
    .filter((id) => labels.has(id))
    .map((id) => ({ id, label: labels.get(id)!, bucket: bucketsFor([id], closure)[0] ?? 'other' }));
  for (const part of chunks(values)) {
    await db
      .insert(genre)
      .values(part)
      .onConflictDoUpdate({ target: genre.id, set: excludedSet(genre, ['label', 'bucket']) });
  }
}

/** Properties that no stored film has: a sign that a query or a property id is wrong. */
export function missingProperties(rows: FilmRow[]): string[] {
  const checks: Array<[string, (r: FilmRow) => boolean]> = [
    ['P136 genre', (r) => (r.genreQids?.length ?? 0) > 0],
    ['P57 director', (r) => (r.directorQids?.length ?? 0) > 0],
    ['P161 cast member', (r) => (r.castQids?.length ?? 0) > 0],
    ['P179 series', (r) => r.seriesQid != null],
    ['P8345 franchise', (r) => r.franchiseQid != null],
    ['P1657 MPA film rating', (r) => r.mpaRating != null],
    ['P345 IMDb ID', (r) => r.imdbId != null],
    ['P4947 TMDB movie ID', (r) => r.tmdbId != null],
    ['P166 award received', (r) => (r.awardWins ?? 0) > 0],
    ['P1411 nominated for', (r) => (r.awardNoms ?? 0) > 0],
    ['P444 review score', (r) => (r.criticScores?.length ?? 0) > 0],
    ['P495 country of origin', (r) => (r.countryCodes?.length ?? 0) > 0],
    ['P364 original language', (r) => (r.languageCodes?.length ?? 0) > 0],
  ];
  return checks.filter(([, has]) => !rows.some(has)).map(([name]) => name);
}

export function chunks<T>(items: T[], size = DETAIL_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
