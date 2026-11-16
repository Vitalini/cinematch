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
import { getEmbedder, type Embedder } from '../data/embed/model.ts';
import { openDb, type Db } from '../db/client.ts';
import { createMemorySource } from '../engine/memory-source.ts';
import { rank, recommend, retrievalVector } from '../engine/recommend.ts';
import { requestTarget } from '../engine/score.ts';
import { buildFilters } from '../engine/filters.ts';
import type { Candidate, CandidateSource, RecommendInput, RecommendRequest } from '../engine/types.ts';
import { DEFAULT_WEIGHTS, type Weights } from '../engine/weights.ts';
import { loadCatalog } from '../server/candidates.ts';
import { parseText, titleResolver } from '../server/parse-text.ts';
import { buildProfile } from '../server/profile.ts';
import { genreOnly, mostPopular, requestGenres, type BaselineFilm } from './baselines.ts';
import { assertCoverage, EXPECTED_QUERIES, goldenPrecision, indexLabels, judgedCoverage, loadGolden, GOLDEN_DIR, GOLDEN_SETS, type GoldenQuery, type GoldenSet, type LabelIndex, type Ranking } from './golden.ts';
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
}

export async function loadEvalCatalog(db: Db): Promise<EvalCatalog> {
  const { films, centroids } = await loadCatalog(db);
  const rows = await db.execute<{ id: string; title: string; year: number | null; runtime_min: number | null; genre_buckets: string[]; description: string | null; lead: string | null }>(sql`
    select f.id, f.title, f.year, f.runtime_min, f.genre_buckets, f.description, left(t.lead_excerpt, 300) as lead
    from film f left join film_text t on t.film_id = f.id`);
  const info = new Map(rows.rows.map((r) => [r.id, { title: r.title, year: r.year, runtimeMin: r.runtime_min, buckets: r.genre_buckets, description: r.description, lead: r.lead }]));
  const version = await db.execute<{ v: string | null }>(sql`select max(catalog_version) as v from film`);
  return {
    films,
    byId: new Map(films.map((f) => [f.id, f])),
    baseline: films.map((candidate) => ({ candidate, buckets: info.get(candidate.id)?.buckets ?? [] })),
    info,
    source: createMemorySource(films, centroids),
    catalogVersion: version.rows[0]?.v ?? 'unknown',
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
export async function prepareQueries(queries: readonly GoldenQuery[], catalog: EvalCatalog, deps: { embedder: Embedder; resolveTitle(title: string): Promise<string | null> }): Promise<PreparedQuery[]> {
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

/** The engine's candidates per query, fetched once so that tuning only re-runs `rank`. */
export async function cacheCandidates(prepared: readonly PreparedQuery[], catalog: EvalCatalog, weights: Weights = DEFAULT_WEIGHTS): Promise<Map<string, Candidate[]>> {
  const out = new Map<string, Candidate[]>();
  for (const p of prepared) {
    const { request } = p.input;
    const centroid = request.moodId && !request.queryVector && !request.seed ? await catalog.source.moodCentroid(request.moodId) : null;
    out.set(
      p.query.id,
      await catalog.source.candidates({
        vector: retrievalVector(p.input, weights, p.seed, centroid),
        target: requestTarget(p.input, p.seed),
        moodId: request.moodId ?? null,
        filters: buildFilters(p.input, p.seed),
        limit: weights.candidatesPerHalf,
      }),
    );
  }
  return out;
}

export function rankEngine(prepared: readonly PreparedQuery[], candidates: ReadonlyMap<string, Candidate[]>, weights: Weights): Map<string, string[]> {
  return new Map(prepared.map((p) => [p.query.id, rank(candidates.get(p.query.id)!, p.input, weights, { seed: p.seed, liked: p.liked }).items.map((i) => i.filmId)]));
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

/** Everything a golden run needs: the catalog, the parsed queries and the label index. */
export async function openGoldenRun(
  db: Db,
  set: GoldenSet = 'main',
  loaded?: EvalCatalog,
): Promise<{ catalog: EvalCatalog; prepared: PreparedQuery[]; labels: LabelIndex; queries: GoldenQuery[] }> {
  const golden = loadGolden(GOLDEN_DIR, set);
  const catalog = loaded ?? (await loadEvalCatalog(db));
  const labels = indexLabels(golden.labels, golden.queries, new Set(catalog.info.keys()));
  const prepared = await prepareQueries(golden.queries, catalog, { embedder: await getEmbedder(), resolveTitle: titleResolver(db) });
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
    const file = writeReport(set === 'main' ? 'golden' : `golden-${set}`, { catalogVersion: catalog.catalogVersion, rows, rankings });
    console.log(`report: ${file.slice(resolve(REPORTS_DIR, '..', '..').length + 1)}`);
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
