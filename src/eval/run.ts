/**
 * Runs the engine and both baselines on the golden queries and prints one row per system.
 *
 *   npm run eval:golden            # Precision@5 and coverage on the local catalog
 *   npm run eval:golden -- --check # also validates the files and fails below the coverage minimum
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../cli.ts';
import { parseTagFile, readTagFile } from '../data/axes/tagfile.ts';
import { getEmbedder } from '../data/embed/model.ts';
import { openDb, type Db } from '../db/client.ts';
import { createMemorySource } from '../engine/memory-source.ts';
import { candidateQuery, fetchScales, moreKeeping, rank, recommend } from '../engine/recommend.ts';
import type { Scales } from '../engine/scale.ts';
import type { Candidate, CandidateSource, RecommendInput, RecommendRequest, RecommendResult } from '../engine/types.ts';
import { DEFAULT_WEIGHTS, type Weights } from '../engine/weights.ts';
import { loadCatalog } from '../server/candidates.ts';
import { parseText, type ParseDeps } from '../server/parse-text.ts';
import { loadTextNames } from '../server/text-names.ts';
import { buildProfile } from '../server/build-profile.ts';
import { genreOnly, mostPopular, requestGenres, type BaselineFilm } from './baselines.ts';
import { assertCoverage, EXPECTED_QUERIES, goldenPrecision, indexLabels, judgedCoverage, loadGolden, GOLDEN_DIR, GOLDEN_SETS, type GoldenLabel, type GoldenQuery, type GoldenSet, type LabelIndex, type Ranking } from './golden.ts';
import { fromRoot } from '../paths.ts';

export const REPORTS_DIR = fromRoot('eval', 'reports');
export const SYSTEMS = ['engine', 'popular', 'genre'] as const;
export type System = (typeof SYSTEMS)[number];
/** Picks kept per query and system: the top 10 feed the label pool, the top 5 the metric. */
export const POOL_K = 10;

export interface FilmInfo {
  title: string;
  year: number | null;
  runtimeMin: number | null;
  buckets: string[];
  description: string | null;
  lead: string | null;
}

export interface EvalCatalog {
  films: Candidate[];
  byId: Map<string, Candidate>;
  baseline: BaselineFilm[];
  info: Map<string, FilmInfo>;
  source: CandidateSource;
  catalogVersion: string;
  /** md5 over the named columns (`CHECKSUM_COLUMNS`) of the evaluated films. */
  catalogChecksum: string;
}

/** Films added by hand in the admin; the evaluation never reads them. */
const NOT_ADDED = sql.raw(`f.id not in (select title_id from admin_title where kind = 'film')`);

/**
 * The columns the catalogue checksum reads, by table alias. The list is fixed: a column added to a
 * table later leaves the checksum unchanged until it is named here.
 */
export const CHECKSUM_COLUMNS = {
  f: ['id', 'title', 'description', 'enwiki_title', 'year', 'release_date', 'runtime_min', 'genre_qids', 'genre_buckets', 'primary_genre', 'director_qids', 'cast_qids', 'series_qid', 'franchise_qid', 'mpa_rating', 'min_age', 'imdb_id', 'tmdb_id', 'sitelinks', 'award_wins', 'award_noms', 'critic_scores', 'quality', 'quality_pct', 'pop_pct', 'wd_revid', 'fetched_at', 'catalog_version'],
  t: ['text_en', 'lead_excerpt', 'word_count', 'text_quality', 'wp_revid', 'text_hash', 'fetched_at'],
  e: ['model', 'embedding', 'text_hash'],
  m: ['tone', 'pace', 'intensity', 'complexity', 'moods', 'mood_fits', 'family_ok', 'family', 'tag_min_age', 'known', 'method', 'method_version', 'text_hash', 'tagged_at'],
} as const;
const CHECKSUM_ROW = sql.raw(Object.entries(CHECKSUM_COLUMNS).flatMap(([alias, cols]) => cols.map((c) => `quote_nullable(${alias}.${c}::text)`)).join(" || '/' || "));

/** A checksum of what the evaluation reads, so a score change can be traced to a catalog change. */
export async function catalogChecksum(db: Db): Promise<string> {
  const res = await db.execute<{ h: string | null }>(sql`
    select md5(string_agg(row_text, '|' order by id)) as h from (
      select f.id, ${CHECKSUM_ROW} as row_text
      from film f left join film_text t on t.film_id = f.id left join film_embedding e on e.film_id = f.id left join film_mood m on m.film_id = f.id
      where ${NOT_ADDED}
    ) x`);
  return res.rows[0]?.h ?? 'empty';
}

/** The raw catalog, without admin edits, hides or hand-added titles, so the scores stay reproducible. */
export async function loadEvalCatalog(db: Db): Promise<EvalCatalog> {
  const { films, centroids } = await loadCatalog(db, { excludeAdded: true });
  const rows = await db.execute<{ id: string; title: string; year: number | null; runtime_min: number | null; genre_buckets: string[]; description: string | null; lead: string | null }>(sql`
    select f.id, f.title, f.year, f.runtime_min, f.genre_buckets, f.description, left(t.lead_excerpt, 300) as lead
    from film f left join film_text t on t.film_id = f.id where ${NOT_ADDED}`);
  const info = new Map(rows.rows.map((r) => [r.id, { title: r.title, year: r.year, runtimeMin: r.runtime_min, buckets: r.genre_buckets, description: r.description, lead: r.lead }]));
  const version = await db.execute<{ v: string | null }>(sql`select max(catalog_version) as v from film f where ${NOT_ADDED}`);
  return {
    films,
    byId: new Map(films.map((f) => [f.id, f])),
    baseline: films.map((candidate) => ({ candidate, buckets: info.get(candidate.id)?.buckets ?? [] })),
    info,
    source: createMemorySource(films, centroids),
    catalogVersion: version.rows[0]?.v ?? 'unknown',
    catalogChecksum: await catalogChecksum(db),
  };
}

export interface PreparedQuery {
  query: GoldenQuery;
  input: RecommendInput;
  seed: Candidate | null;
  liked: Candidate[];
  genres: string[];
}

/** Turns golden queries into engine inputs. Free-text queries go through the same parser as the app. */
export async function prepareQueries(queries: readonly GoldenQuery[], catalog: EvalCatalog, deps: ParseDeps): Promise<PreparedQuery[]> {
  const out: PreparedQuery[] = [];
  for (const query of queries) {
    let request: RecommendRequest = { ...query.request, k: POOL_K };
    if (query.kind === 'text') request = { ...request, ...(await parseText(query.text, deps)).request, k: POOL_K };
    const love = query.profile === 'none' ? [] : query.profile.love;
    const dislike = query.profile === 'none' ? [] : (query.profile.dislike ?? []);
    const reactions = [...love.map((filmId) => ({ filmId, kind: 'love' as const })), ...dislike.map((filmId) => ({ filmId, kind: 'dislike' as const }))];
    const vectors = new Map(reactions.flatMap(({ filmId: id }) => (catalog.byId.has(id) ? [[id, catalog.byId.get(id)!.embedding] as const] : [])));
    const profile = buildProfile(reactions, vectors);
    const input: RecommendInput = { request, profile, catalogVersion: catalog.catalogVersion };
    const seed = request.seed ? (catalog.byId.get(request.seed.filmId) ?? null) : null;
    const liked = [...profile.likedIds].flatMap((id) => catalog.byId.get(id) ?? []);
    out.push({ query, input, seed, liked, genres: requestGenres(input, query.text, seed ? (catalog.info.get(seed.id)?.buckets ?? []) : null) });
  }
  return out;
}

export type Rankings = Record<System, Map<string, string[]>>;

/** What `recommend` fetches for one query: its candidates and the catalog scales of its references. */
export interface CachedQuery {
  candidates: Candidate[];
  scales: Scales;
}

/**
 * The engine's candidates and catalog scales per query, fetched once so that tuning only re-runs
 * `rank`. Without the scales, `rank` would measure them over the candidates instead of the catalog.
 */
export async function cacheCandidates(prepared: readonly PreparedQuery[], catalog: EvalCatalog, weights: Weights = DEFAULT_WEIGHTS): Promise<Map<string, CachedQuery>> {
  const out = new Map<string, CachedQuery>();
  for (const p of prepared) {
    const query = await candidateQuery(p.input, weights, p.seed, catalog.source);
    const candidates = await catalog.source.candidates(query);
    const scales = await fetchScales(catalog.source, p.input, p.seed, p.liked);
    if (p.seed) candidates.push(...(await moreKeeping(candidates, p.seed, scales.seed!, query, p.input, weights, catalog.source)));
    out.set(p.query.id, { candidates, scales });
  }
  return out;
}

/** Ranks one query from its cached candidates with the same catalog scales `recommend` uses. */
export function rankCached(p: PreparedQuery, cached: ReadonlyMap<string, CachedQuery>, weights: Weights): RecommendResult {
  const { candidates, scales } = cached.get(p.query.id)!;
  return rank(candidates, p.input, weights, { seed: p.seed, liked: p.liked, scales });
}

export async function runSystems(prepared: readonly PreparedQuery[], catalog: EvalCatalog, weights: Weights = DEFAULT_WEIGHTS): Promise<Rankings> {
  const engine = new Map<string, string[]>();
  for (const p of prepared) engine.set(p.query.id, (await recommend(p.input, { source: catalog.source, weights })).items.map((i) => i.filmId));
  return {
    engine,
    popular: new Map(prepared.map((p) => [p.query.id, mostPopular(catalog.baseline, p.input, p.seed, POOL_K)])),
    genre: new Map(prepared.map((p) => [p.query.id, genreOnly(catalog.baseline, p.input, p.seed, p.genres, POOL_K)])),
  };
}

export interface SystemRow {
  system: System;
  precision5: number;
  coverage: number;
}

export function summarize(rankings: Rankings, labels: LabelIndex): SystemRow[] {
  return SYSTEMS.map((system) => ({ system, precision5: goldenPrecision(rankings[system], labels), coverage: judgedCoverage(rankings[system], labels) }));
}

export const formatRows = (rows: readonly SystemRow[]) => ['system   P@5    coverage', ...rows.map((r) => `${r.system.padEnd(8)} ${r.precision5.toFixed(3)}  ${r.coverage.toFixed(3)}`)].join('\n');

/** The parsed queries of a golden set, without its labels: a label may name a film that this catalog does not hold. */
export async function prepareGolden(db: Db, set: GoldenSet, catalog: EvalCatalog): Promise<PreparedQuery[]> {
  return prepareQueries(loadGolden(GOLDEN_DIR, set).queries, catalog, { embedder: await getEmbedder(), names: await loadTextNames(db) });
}

/**
 * The labels of a golden set that name a film the catalogue does not hold, or null. A new catalogue
 * holds other recent films than the one the labels were written on, so such a label is no error
 * while the tag file knows the film: the film cannot be picked, and the coverage check still
 * finds a pick without a label. An empty catalogue has no pick to find, so it stops the run.
 */
export function absentLabels(set: GoldenSet, labels: readonly Pick<GoldenLabel, 'film_id'>[], catalog: ReadonlyMap<string, unknown>): string | null {
  if (catalog.size === 0) throw new Error('the catalogue holds no films: run `npm run setup` first');
  const absent = labels.filter((l) => !catalog.has(l.film_id)).map((l) => l.film_id);
  if (absent.length === 0) return null;
  return `${set}: ${absent.length} labels name films that this catalogue does not hold (${[...new Set(absent)].join(', ')}); they count for no pick`;
}

/** Everything a golden run needs: the catalog, the parsed queries and the label index. */
export async function openGoldenRun(
  db: Db,
  set: GoldenSet = 'main',
  loaded?: EvalCatalog,
): Promise<{ catalog: EvalCatalog; prepared: PreparedQuery[]; labels: LabelIndex; queries: GoldenQuery[] }> {
  const golden = loadGolden(GOLDEN_DIR, set);
  const catalog = loaded ?? (await loadEvalCatalog(db));
  const labels = indexLabels(golden.labels, golden.queries, new Set([...catalog.info.keys(), ...parseTagFile(readTagFile() ?? '').map((t) => t.id)]));
  const absent = absentLabels(set, golden.labels, catalog.info);
  if (absent) console.log(absent);
  const prepared = await prepareGolden(db, set, catalog);
  return { catalog, prepared, labels, queries: golden.queries };
}

export function writeReport(name: string, body: unknown): string {
  mkdirSync(REPORTS_DIR, { recursive: true });
  const file = resolve(REPORTS_DIR, `${name}.json`);
  writeFileSync(file, JSON.stringify(body, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : v), 2));
  return file;
}

export const rankingsTop = (r: Ranking, k = 5) => new Map([...r].map(([q, ids]) => [q, ids.slice(0, k)]));

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { check: { type: 'boolean', default: false }, dir: { type: 'string' }, set: { type: 'string', default: 'main' } } });
  const set = values.set as GoldenSet;
  if (!(set in GOLDEN_SETS)) throw new Error(`--set must be one of: ${Object.keys(GOLDEN_SETS).join(', ')}`);
  const { db, close } = await openDb(values.dir ? `pglite:${values.dir}` : undefined);
  try {
    const { catalog, prepared, labels, queries } = await openGoldenRun(db, set);
    const rankings = await runSystems(prepared, catalog);
    const rows = summarize(rankings, labels);
    if (values.check && set === 'main') {
      if (queries.length !== EXPECTED_QUERIES) throw new Error(`expected ${EXPECTED_QUERIES} queries, found ${queries.length}`);
      for (const s of SYSTEMS) assertCoverage(s, rankings[s], labels);
      console.log(`queries ${queries.length}, coverage >= 0.9: OK`);
      return;
    }
    console.log(formatRows(rows));
    const file = writeReport(set === 'main' ? 'golden' : `golden-${set}`, { catalogVersion: catalog.catalogVersion, catalogChecksum: catalog.catalogChecksum, rows, rankings });
    console.log(`report: ${file.slice(resolve(REPORTS_DIR, '..', '..').length + 1)}`);
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
