/**
 * Optional offline check on MovieLens ml-latest-small: Recall@20 and NDCG@10 of the engine's
 * taste-only picks against each user's later likes, next to the most-popular baseline.
 *
 *   npm run eval:movielens
 *
 * The archive is downloaded once into data/movielens/ (git-ignored). Any failure, or a run
 * over the time budget, prints "SKIP movielens: <reason>" and exits 0: the check is optional.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../cli.ts';
import { openDb } from '../db/client.ts';
import { recommend } from '../engine/recommend.ts';
import type { RecommendInput } from '../engine/types.ts';
import { buildProfile, type Reaction } from '../server/build-profile.ts';
import { mostPopular } from './baselines.ts';
import { bootstrap, ndcgAtK, recallAtK } from './metrics.ts';
import { shuffle } from './prng.ts';
import { loadEvalCatalog, writeReport } from './run.ts';
import { fromRoot } from '../paths.ts';

export const MOVIELENS_URL = 'https://files.grouplens.org/datasets/movielens/ml-latest-small.zip';
export const MOVIELENS_DIR = fromRoot('data', 'movielens');
/** The whole run, download included, must finish within this budget. */
export const BUDGET_MS = 5 * 60_000;
/** MovieLens stars (0.5-5) at or above this count as a like. */
export const LIKE_STARS = 4;
/** Share of each user's ratings, oldest first, that builds the profile; the rest is the test. */
export const TRAIN_SHARE = 0.8;
export const MIN_TRAIN_LIKES = 5;
export const MAX_USERS = 200;

export interface Rating {
  userId: number;
  filmId: string;
  stars: number;
  timestamp: number;
}

export type FetchLike = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

export class Skip extends Error {}

/** Downloads and unpacks the archive unless its CSV files are already there. */
export async function ensureMovieLens(dir: string, fetchImpl: FetchLike, deadline: number): Promise<{ links: string; ratings: string }> {
  const csv = (name: string) => resolve(dir, 'ml-latest-small', name);
  if (!existsSync(csv('links.csv')) || !existsSync(csv('ratings.csv'))) {
    let res;
    try {
      res = await fetchImpl(MOVIELENS_URL, { signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) });
    } catch (err) {
      throw new Skip(`download failed (${err instanceof Error ? err.message : String(err)})`);
    }
    if (!res.ok) throw new Skip(`download failed (HTTP ${res.status})`);
    mkdirSync(dir, { recursive: true });
    const zip = resolve(dir, 'ml-latest-small.zip');
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    try {
      execFileSync('unzip', ['-o', '-q', zip, 'ml-latest-small/links.csv', 'ml-latest-small/ratings.csv', '-d', dir], { stdio: 'ignore' });
    } catch {
      throw new Skip('could not unpack the archive');
    }
  }
  return { links: readFileSync(csv('links.csv'), 'utf8'), ratings: readFileSync(csv('ratings.csv'), 'utf8') };
}

const rows = (text: string) =>
  text
    .split('\n')
    .slice(1)
    .filter((l) => l.trim() !== '')
    .map((l) => l.split(','));

/** Ratings of catalog films: MovieLens ids map to IMDb ids, IMDb ids to catalog QIDs. */
export function joinRatings(links: string, ratings: string, qidByImdb: ReadonlyMap<string, string>): Rating[] {
  const qidByMovie = new Map<string, string>();
  for (const [movieId, imdbId] of rows(links)) {
    const qid = imdbId ? qidByImdb.get(`tt${imdbId.padStart(7, '0')}`) : undefined;
    if (movieId && qid) qidByMovie.set(movieId, qid);
  }
  return rows(ratings).flatMap(([userId, movieId, stars, timestamp]) => {
    const filmId = qidByMovie.get(movieId!);
    return filmId ? [{ userId: Number(userId), filmId, stars: Number(stars), timestamp: Number(timestamp) }] : [];
  });
}

export interface UserSplit {
  userId: number;
  train: Rating[];
  /** Films liked in the later share of the user's ratings. */
  relevant: Set<string>;
}

/** Per user, oldest ratings first: the first TRAIN_SHARE trains, later likes are the test. */
export function temporalSplit(ratings: readonly Rating[]): UserSplit[] {
  const byUser = new Map<number, Rating[]>();
  for (const r of ratings) {
    const list = byUser.get(r.userId);
    if (list) list.push(r);
    else byUser.set(r.userId, [r]);
  }
  const out: UserSplit[] = [];
  for (const [userId, rs] of [...byUser].sort((a, b) => a[0] - b[0])) {
    rs.sort((a, b) => a.timestamp - b.timestamp || (a.filmId < b.filmId ? -1 : 1));
    const cut = Math.floor(rs.length * TRAIN_SHARE);
    const train = rs.slice(0, cut);
    const seen = new Set(train.map((r) => r.filmId));
    const relevant = new Set(rs.slice(cut).filter((r) => r.stars >= LIKE_STARS && !seen.has(r.filmId)).map((r) => r.filmId));
    if (train.filter((r) => r.stars >= LIKE_STARS).length >= MIN_TRAIN_LIKES && relevant.size > 0) out.push({ userId, train, relevant });
  }
  return out;
}

/** MovieLens stars become "seen" reactions rated 1-10, so 4 stars and up count as liked. */
export const toReactions = (train: readonly Rating[]): Reaction[] => train.map((r) => ({ filmId: r.filmId, kind: 'seen', rating: Math.round(r.stars * 2) }));

export async function runMovieLens(opts: { fetchImpl?: FetchLike; dir?: string; log?: (line: string) => void } = {}): Promise<'done' | 'skipped'> {
  const log = opts.log ?? console.log;
  const deadline = Date.now() + BUDGET_MS;
  const skip = (err: unknown): 'skipped' => {
    if (!(err instanceof Skip)) throw err;
    log(`SKIP movielens: ${err.message}`);
    return 'skipped';
  };
  let files;
  try {
    files = await ensureMovieLens(opts.dir ?? MOVIELENS_DIR, opts.fetchImpl ?? (fetch as FetchLike), deadline);
  } catch (err) {
    return skip(err);
  }
  const { db, close } = await openDb();
  try {
    const catalog = await loadEvalCatalog(db);
    const imdb = await db.execute<{ id: string; imdb_id: string }>(sql`select id, imdb_id from film where imdb_id is not null`);
    const splits = temporalSplit(joinRatings(files.links, files.ratings, new Map(imdb.rows.map((r) => [r.imdb_id, r.id]))));
    if (splits.length === 0) throw new Skip('no MovieLens user has enough ratings of catalog films');
    const users = shuffle(splits, 7).slice(0, MAX_USERS);
    const engine = { recall20: [] as number[], ndcg10: [] as number[] };
    const popular = { recall20: [] as number[], ndcg10: [] as number[] };
    for (const u of users) {
      if (Date.now() > deadline) throw new Skip('over the 5-minute budget');
      const profile = buildProfile(toReactions(u.train), new Map(u.train.flatMap((r) => (catalog.byId.has(r.filmId) ? [[r.filmId, catalog.byId.get(r.filmId)!.embedding] as const] : []))));
      const input: RecommendInput = { request: { company: 'solo', k: 20 }, profile, catalogVersion: catalog.catalogVersion };
      const picks = (await recommend(input, { source: catalog.source })).items.map((i) => i.filmId);
      const pop = mostPopular(catalog.baseline, input, null, 20);
      engine.recall20.push(recallAtK(picks, u.relevant, 20));
      engine.ndcg10.push(ndcgAtK(picks, u.relevant, 10));
      popular.recall20.push(recallAtK(pop, u.relevant, 20));
      popular.ndcg10.push(ndcgAtK(pop, u.relevant, 10));
    }
    const summary = Object.fromEntries(
      Object.entries({ engine, popular }).map(([name, m]) => [name, { recall20: bootstrap(m.recall20), ndcg10: bootstrap(m.ndcg10) }]),
    );
    const fmt = (b: { mean: number; lo: number; hi: number }) => `${b.mean.toFixed(3)} [${b.lo.toFixed(3)}, ${b.hi.toFixed(3)}]`;
    log(`movielens: ${users.length} users of ${splits.length} eligible, 95% bootstrap intervals`);
    for (const [name, s] of Object.entries(summary)) log(`${name.padEnd(8)} Recall@20 ${fmt(s.recall20)}  NDCG@10 ${fmt(s.ndcg10)}`);
    writeReport('movielens', { users: users.length, eligible: splits.length, summary });
    return 'done';
  } catch (err) {
    return skip(err);
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(async () => void (await runMovieLens()));
