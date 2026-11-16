import { notInArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { film, genre, person } from '../../db/schema.ts';
import { minAgeFor } from '../film-facts.ts';
import { fmt, progress, writeStep } from '../setup-state.ts';
import { QueryTimeoutError, type WikidataClient } from './client.ts';
import { bucketOfRoot, bucketsFor, GENRE_BUCKETS, GENRE_ROOTS, primaryGenreFor, type GenreBucket } from './genres.ts';
import {
  awardsQuery,
  coreQuery,
  genreClosureQuery,
  labelsQuery,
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
  type PoolEntry,
} from './queries.ts';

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
 * sitelinks (ties by QID), fetches details in batches and writes them. Films from an earlier,
 * larger run that fall outside the new selection are removed.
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
    .sort((a, b) => b.sitelinks - a.sitelinks || qidNum(a.id) - qidNum(b.id));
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

  // 5. Drop films outside this selection.
  const keptIds = kept.map((r) => r.id);
  if (keptIds.length > 0) await db.delete(film).where(notInArray(film.id, keptIds));
  else await db.delete(film);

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

async function genreClosure(client: WikidataClient): Promise<Map<string, Set<GenreBucket>>> {
  const roots = bucketOfRoot();
  const rows = await client.query(genreClosureQuery(GENRE_BUCKETS.flatMap((b) => [...GENRE_ROOTS[b]])));
  const out = new Map<string, Set<GenreBucket>>();
  for (const r of rows) {
    const bucket = roots.get(r.root!);
    if (!bucket) continue;
    const set = out.get(r.genre!) ?? new Set();
    set.add(bucket);
    out.set(r.genre!, set);
  }
  return out;
}

async function detailRows(
  client: WikidataClient,
  batch: PoolEntry[],
  closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>,
  fetchedAt: Date,
  catalogVersion: string,
): Promise<FilmRow[]> {
  const qids = batch.map((e) => e.id);
  const core = parseCore(await client.query(coreQuery(qids)));
  const relations = parseRelations(await client.query(relationsQuery(qids)));
  const awards = parseAwards(await client.query(awardsQuery(qids)));
  const reviews = parseReviews(await client.query(reviewsQuery(qids)));

  const rows: FilmRow[] = [];
  for (const e of batch) {
    const c = core.get(e.id);
    if (!c) continue;
    const rel = relations.get(e.id);
    const buckets = bucketsFor(rel?.genreQids ?? [], closure);
    rows.push({
      id: e.id,
      title: c.title ?? e.enwikiTitle,
      description: c.description,
      enwikiTitle: e.enwikiTitle,
      year: c.year,
      releaseDate: c.releaseDate,
      runtimeMin: e.runtimeMin,
      genreQids: rel?.genreQids ?? [],
      genreBuckets: buckets,
      primaryGenre: primaryGenreFor(rel?.genreQids ?? [], closure),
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
      wdRevid: c.wdRevid,
      fetchedAt,
      catalogVersion,
    });
  }
  return rows;
}

async function upsertFilms(db: Db, rows: FilmRow[]): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(film)
    .values(rows)
    .onConflictDoUpdate({ target: film.id, set: excludedColumns(rows[0]!) });
}

/** `set` clause that takes every inserted column from the conflicting row. */
function excludedColumns(sample: FilmRow) {
  const cols = film as unknown as Record<string, { name: string }>;
  return Object.fromEntries(
    Object.keys(sample)
      .filter((k) => k !== 'id')
      .map((k) => [k, sql.raw(`excluded.${cols[k]!.name}`)]),
  );
}

async function labelsFor(client: WikidataClient, qids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < qids.length; i += DETAIL_BATCH) {
    for (const [k, v] of parseLabels(await client.query(labelsQuery(qids.slice(i, i + DETAIL_BATCH))))) out.set(k, v);
  }
  return out;
}

async function writePeople(db: Db, client: WikidataClient, rows: FilmRow[]): Promise<void> {
  const ids = [...new Set(rows.flatMap((r) => [...(r.directorQids ?? []), ...(r.castQids ?? [])]))].sort(
    (a, b) => qidNum(a) - qidNum(b),
  );
  const labels = await labelsFor(client, ids);
  const values = [...labels].map(([id, name]) => ({ id, name }));
  for (let i = 0; i < values.length; i += DETAIL_BATCH) {
    await db
      .insert(person)
      .values(values.slice(i, i + DETAIL_BATCH))
      .onConflictDoUpdate({ target: person.id, set: { name: sql.raw('excluded.name') } });
  }
}

async function writeGenres(
  db: Db,
  client: WikidataClient,
  rows: FilmRow[],
  closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>,
): Promise<void> {
  const ids = [...new Set(rows.flatMap((r) => r.genreQids ?? []))].sort((a, b) => qidNum(a) - qidNum(b));
  const labels = await labelsFor(client, ids);
  const values = ids
    .filter((id) => labels.has(id))
    .map((id) => ({ id, label: labels.get(id)!, bucket: bucketsFor([id], closure)[0] ?? 'other' }));
  for (let i = 0; i < values.length; i += DETAIL_BATCH) {
    await db
      .insert(genre)
      .values(values.slice(i, i + DETAIL_BATCH))
      .onConflictDoUpdate({ target: genre.id, set: { label: sql.raw('excluded.label'), bucket: sql.raw('excluded.bucket') } });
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
  ];
  return checks.filter(([, has]) => !rows.some(has)).map(([name]) => name);
}

const qidNum = (q: string) => Number(q.slice(1));
