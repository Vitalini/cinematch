import type { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixtureCatalog } from '../../../db/fixture-catalog.ts';
import { fixtureCandidates } from '../../../engine/__tests__/fixture-source.ts';
import { peerStamp } from '../../admin/peer.ts';
import { createPgSource } from '../../candidates.ts';
import { createRuntime, type Runtime } from '../../runtime.ts';
import { recommendResponse, type RecommendAnswer } from '../schemas.ts';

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
  return h;
}

export const runtimeOn = (h: DbHandle, opts: Partial<Parameters<typeof createRuntime>[0]> = {}): Promise<Runtime> =>
  createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: SECRET, loadEmbedder: async () => stubEmbedder, ...opts });

export const post = (body: unknown, headers: Record<string, string> = {}): Request =>
  new Request('http://localhost/api/public/v1/recommend', {
    method: 'POST',
    headers: { host: 'localhost', 'content-type': 'application/json', 'x-cinematch-peer': peerStamp('127.0.0.1'), ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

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
  return {
    all: () => spy.mock.calls.map(([text, params]) => JSON.stringify([text, params])),
    /** The references whose scale was measured: two parameters each, after the quantiles' own. */
    measured: () =>
      spy.mock.calls.flatMap(([text, params]) => (text.includes('percentile_cont') ? (params ?? []).filter((p): p is string => typeof p === 'string' && p.startsWith('[')) : [])),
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
