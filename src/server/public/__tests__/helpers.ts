import type { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { vi } from 'vitest';
import { GET as facts } from '../../../app/api/public/v1/films/[id]/route.ts';
import { POST as fresh } from '../../../app/api/public/v1/fresh/route.ts';
import { GET as search } from '../../../app/api/public/v1/films/search/route.ts';
import { GET as openapi } from '../../../app/api/public/v1/openapi.json/route.ts';
import { POST as recommend } from '../../../app/api/public/v1/recommend/route.ts';
import { POST as similar } from '../../../app/api/public/v1/similar/route.ts';
import { EMBEDDING_DIM, type Embedder } from '../../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixtureCatalog } from '../../../db/fixture-catalog.ts';
import { loadFixtureReleases } from '../../../db/load-fixture.ts';
import { fixtureCandidates } from '../../../engine/__tests__/fixture-source.ts';
import { peerStamp } from '../../admin/peer.ts';
import { createPgSource } from '../../candidates.ts';
import { createRuntime, type Runtime } from '../../runtime.ts';
import { recommendResponse, type RecommendAnswer } from '../schemas.ts';

// A test file sends more calls in a minute than one caller may. The tests of the limits set their own.
vi.stubEnv('PUBLIC_API_RATE_PER_MIN', '10000');
vi.stubEnv('PUBLIC_API_TOTAL_PER_MIN', '100000');

/** The next call reads the settings again and starts with free slots and no counted call. */
export const resetGuards = () => void delete (globalThis as Record<symbol, unknown>)[Symbol.for('cinematch.public-guards')];

export const TODAY = '2024-06-01';
export const SECRET = 'test-secret-test-secret-test-secret';

/** Every text embeds to one vector that is near no film. */
export const stubEmbedder: Embedder = {
  model: 'stub',
  dim: EMBEDDING_DIM,
  embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM).fill(1 / Math.sqrt(EMBEDDING_DIM))),
};

export async function openCatalog(): Promise<DbHandle> {
  const h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  await loadFixtureReleases(h.db, TODAY);
  return h;
}

export const runtimeOn = (h: DbHandle, opts: Partial<Parameters<typeof createRuntime>[0]> = {}): Promise<Runtime> =>
  createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: SECRET, loadEmbedder: async () => stubEmbedder, ...opts });

const URL_BASE = 'http://localhost/api/public/v1/';
export const fromHere = (headers: Record<string, string> = {}) => ({ host: 'localhost', 'x-cinematch-peer': peerStamp('127.0.0.1'), ...headers });

export const post = (body: unknown, headers: Record<string, string> = {}, path = 'recommend'): Request =>
  new Request(`${URL_BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...fromHere(headers) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

/** One public request: a path with its query, and the body of a POST. */
export type Call = readonly [path: string, body?: object];

const POSTS: Record<string, typeof recommend> = { recommend, similar, fresh };

/** Sends a request to the route file that serves its path. */
export function send([path, body]: Call, headers: Record<string, string> = {}): Promise<Response> {
  if (body) return POSTS[path]!(post(body, headers, path));
  const req = new Request(`${URL_BASE}${path}`, { headers: fromHere(headers) });
  if (path === 'openapi.json') return openapi(req);
  const id = new URL(req.url).pathname.split('/').at(-1)!;
  return id === 'search' ? search(req) : facts(req, { params: Promise.resolve({ id }) });
}

/** The answer of a call that must succeed, checked against the response schema. */
export async function answerOf(res: Response): Promise<RecommendAnswer> {
  const body: unknown = await res.json();
  if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(body)}`);
  return recommendResponse.parse(body);
}

/** Leaves only `ids` in the running, so an answer says which of them passed. */
export const only = (...ids: string[]) => ({ exclude: fixtureCandidates.map((c) => c.id).filter((id) => !ids.includes(id)), k: 10 });

/** Records the text and the parameters of every query from now on. */
export function recordQueries(h: DbHandle) {
  const spy = vi.spyOn((h.db as unknown as { $client: PGlite }).$client, 'query');
  // Two parameters for each reference, after the quantiles' own.
  const measured = () =>
    spy.mock.calls.flatMap(([text, params]) => (text.includes('percentile_cont') ? [(params ?? []).filter((p): p is string => typeof p === 'string' && p.startsWith('['))] : []));
  return {
    all: () => spy.mock.calls.map(([text, params]) => JSON.stringify([text, params])),
    /** The references whose scale was measured. */
    measured: () => measured().flat(),
    /** How many references each measuring query took. */
    perQuery: () => measured().map((refs) => refs.length),
    stop: () => spy.mockRestore(),
  };
}

export const PROFILE_TABLES = ['profile', 'reaction', 'profile_taste', 'recommendation_log', 'tv_series_watch'] as const;

/** The full content of the profile tables. */
export async function profileContent(h: DbHandle): Promise<string> {
  const rows = [];
  for (const table of PROFILE_TABLES) rows.push([table, (await h.db.execute(sql.raw(`select t::text as r from ${table} t order by 1`))).rows]);
  return JSON.stringify(rows);
}
