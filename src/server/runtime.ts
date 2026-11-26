import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { sql } from 'drizzle-orm';
import { loadEnv } from '../config/env.ts';
import { getEmbedder, modelCached, type Embedder } from '../data/embed/model.ts';
import { openDb, type Db } from '../db/client.ts';
import type { CandidateSource } from '../engine/types.ts';
import { llmFromEnv, type Llm } from '../llm/client.ts';
import { fromRoot } from '../paths.ts';
import { createCandidateSource } from './candidates.ts';
import { parseText } from './parse-text.ts';
import { loadIndex, type SearchIndex } from './search.ts';

export type ModelState = 'idle' | 'loading' | 'ready' | 'unavailable';

/** Everything a request handler needs. One per server process. */
export interface Runtime {
  db: Db;
  source: CandidateSource;
  catalogVersion: string;
  cookieSecret: string;
  /** The optional LLM, or null (the default) for the rules and templates only. */
  llm: Llm | null;
  /** The embedding model, loaded on first use; rejects when the weights are not cached. */
  embedder(): Promise<Embedder>;
  modelState(): ModelState;
  /** The title index, built on first use and kept for the life of the process. */
  searchIndex(): Promise<SearchIndex>;
}

/** Builds a runtime over an open database. The server builds one; tests build one per suite. */
export async function createRuntime(opts: {
  db: Db;
  source: CandidateSource;
  cookieSecret: string;
  loadEmbedder: () => Promise<Embedder>;
  llm?: Llm | null;
}): Promise<Runtime> {
  const version = await opts.db.execute<{ v: string | null }>(sql`select max(catalog_version) as v from film`);
  let state: ModelState = 'idle';
  let model: Promise<Embedder> | null = null;
  const load = async () => {
    state = 'loading';
    const e = await opts.loadEmbedder();
    // The parser embeds the mood and axis prompts once; doing it here keeps the first request fast.
    await parseText('a warm, slow film', { embedder: e, resolveTitle: async () => null });
    state = 'ready';
    return e;
  };
  const embedder = () =>
    (model ??= load().catch((err: unknown) => {
      state = 'unavailable';
      model = null;
      throw err;
    }));
  let index: Promise<SearchIndex> | null = null;
  const searchIndex = () =>
    (index ??= loadIndex(opts.db).catch((err: unknown) => {
      index = null;
      throw err;
    }));
  return {
    db: opts.db,
    source: opts.source,
    catalogVersion: version.rows[0]?.v ?? 'unknown',
    cookieSecret: opts.cookieSecret,
    llm: opts.llm ?? null,
    embedder,
    modelState: () => state,
    searchIndex,
  };
}

export const SECRET_FILE = fromRoot('data', 'secret');

/** COOKIE_SECRET, else a random per-install secret kept in `data/secret` (git-ignored). */
export function cookieSecret(fromEnv: string | undefined, file = SECRET_FILE): string {
  if (fromEnv) return fromEnv;
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const secret = randomBytes(32).toString('hex');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${secret}\n`, { mode: 0o600 });
  return secret;
}

interface Shared {
  runtime?: Promise<Runtime>;
}

/**
 * The process-wide state lives on `globalThis`: PGlite allows one client per data folder, and
 * Next.js may evaluate this module more than once (dev reloads, separate route bundles).
 */
const shared: Shared = ((globalThis as Record<symbol, Shared>)[Symbol.for('cinematch.server')] ??= {});

async function openRuntime(): Promise<Runtime> {
  const env = loadEnv();
  const handle = await openDb(env.DATABASE_URL);
  const close = () => void handle.close().finally(() => process.exit(0));
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  console.log(`[cinematch] database open (${env.DATABASE_URL ?? 'pglite:data/pglite'}, pid ${process.pid})`);
  return createRuntime({
    db: handle.db,
    source: await createCandidateSource(handle.db, env.VECTOR_BACKEND ?? 'pgvector'),
    cookieSecret: cookieSecret(env.COOKIE_SECRET),
    llm: llmFromEnv(env),
    loadEmbedder: async () => {
      if (!modelCached()) throw new Error('The embedding model is not cached: run npm run model:fetch');
      return getEmbedder();
    },
  });
}

/** The one runtime of this process, opened on first use. */
export function getRuntime(): Promise<Runtime> {
  shared.runtime ??= openRuntime().catch((err: unknown) => {
    shared.runtime = undefined;
    throw err;
  });
  return shared.runtime;
}

/** Opens the database, builds the title index and loads the model in the background, so the first request is fast. */
export function warmUp(): void {
  getRuntime()
    .then(async (rt) => {
      await rt.searchIndex();
      return rt.embedder();
    })
    .then(
      () => console.log('[cinematch] language model ready'),
      (err: unknown) => console.warn(`[cinematch] warm-up: ${err instanceof Error ? err.message : String(err)}`),
    );
}

