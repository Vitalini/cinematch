import { randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { sql } from 'drizzle-orm';
import { loadEnv } from '../config/env.ts';
import { getEmbedder, modelCached, type Embedder } from '../data/embed/model.ts';
import { DEFAULT_DATABASE_URL, openDb, pgliteDir, type Db, type DbHandle } from '../db/client.ts';
import { removeServerMarker, writeServerMarker } from '../db/server-marker.ts';
import type { Suitability } from '../engine/age.ts';
import { compareQids } from '../engine/filters.ts';
import type { CandidateSource, RecommendRequest } from '../engine/types.ts';
import { llmFromEnv, type Llm } from '../llm/client.ts';
import { fromRoot } from '../paths.ts';
import { admittedIds, createCandidateSource } from './candidates.ts';
import { trySweepFilmImages } from './film-images/sweep.ts';
import { filmVectors, likedFilmIds } from './profile.ts';
import { createScaleCache, type ScaleCache } from './scale-cache.ts';
import { behindGate } from './gate.ts';
import { parseText } from './parse-text.ts';
import type { TapWork } from './reactions.ts';
import { loadIndex, type SearchIndex } from './search.ts';
import { NO_NAMES } from './text-names.ts';
import { themeCounts, type ThemeCounts } from './themes.ts';

export type ModelState = 'idle' | 'loading' | 'ready' | 'unavailable';

/** A request the engine answered, as it ran: the day, and the text vector the log leaves out. */
export interface Answered {
  profileId: string;
  request: RecommendRequest;
  today: string;
  filmIds: string[];
}

/** Everything a request handler needs. One per server process. */
export interface Runtime {
  db: Db;
  /** The PGlite folder of the open database; null in tests that pass only a `db`. */
  handle: Pick<DbHandle, 'dataDir'> | null;
  /** Rebuilt by `refreshCatalog` when the source holds the catalog in memory. */
  readonly source: CandidateSource;
  /** True when `source` holds the catalog in memory; false when it reads the database live. */
  readonly sourceInMemory: boolean;
  /** Read at open and again by `refreshCatalog`. */
  readonly catalogVersion: string;
  cookieSecret: string;
  /** The optional LLM, or null (the default) for the rules and templates only. */
  llm: Llm | null;
  /** The embedding model, loaded on first use; rejects when the weights are not cached. */
  embedder(): Promise<Embedder>;
  modelState(): ModelState;
  /** The title index, built on first use and again on the first use after `invalidateIndex`. */
  searchIndex(): Promise<SearchIndex>;
  /** The titles per theme under a suitability rule, counted on first use and again after `invalidateIndex`. */
  themeCounts(rule: Suitability): Promise<ThemeCounts>;
  /** The films the picks admit under a suitability rule (`admittedIds`), kept for the last few rules until `invalidateIndex`. */
  admitted(rule: Suitability): Promise<ReadonlySet<string>>;
  /** Counts the calls of `invalidateIndex`, so a cache elsewhere can tell that the catalog changed. */
  readonly revision: number;
  /** Marks the title index, the theme counts and the admitted films stale after a title was added, edited, hidden or deleted. */
  invalidateIndex(): void;
  /** Follows a catalog change: a new catalog version, a fresh index and, for the memory backend, a new source. */
  refreshCatalog(): Promise<void>;
  /** The latest answered requests by id, in memory only, so one can be ranked again (`changedByRatings`). */
  readonly answered: Map<string, Answered>;
  /** What the latest taps on films did, by `tapKey`, in memory only: for a tap that is sent again, and for its Undo. */
  readonly taps: Map<string, TapWork>;
  /** The similarity scales the pg source keeps in memory; null for the memory backend and in tests without one. */
  readonly scaleCache: ScaleCache | null;
}

/** The key of a tap in `taps`: the id comes from a browser, so it is only good within its profile. */
export const tapKey = (profileId: string, tapId: string) => `${profileId} ${tapId}`;

/** Drops the answered requests and the taps of a profile that is reset or deleted. */
export function forgetAnswers(rt: Pick<Runtime, 'answered' | 'taps'>, profileId: string): void {
  for (const [requestId, a] of rt.answered) if (a.profileId === profileId) rt.answered.delete(requestId);
  for (const key of rt.taps.keys()) if (key.startsWith(tapKey(profileId, ''))) rt.taps.delete(key);
}

/** How many rules the runtime keeps the admitted films of: a home has few ages, and each set holds most of the catalog. */
const ADMITTED_KEPT = 4;

/**
 * Keeps what `load` gives per rule, for the last `max` rules used. A failed load is not kept, and
 * takes nothing with it that came after a `clear`.
 */
function cachedByRule<T>(load: (rule: Suitability) => Promise<T>, max = Infinity) {
  const kept = new Map<string, Promise<T>>();
  return {
    clear: () => kept.clear(),
    get(rule: Suitability): Promise<T> {
      const key = `${rule.kids}:${rule.childAge}:${rule.teenAge}:${rule.untaggedBefore ?? ''}`;
      const hit =
        kept.get(key) ??
        load(rule).catch((err: unknown) => {
          if (kept.get(key) === hit) kept.delete(key);
          throw err;
        });
      // The map keeps its order of insertion, so the rule used last goes to the end.
      kept.delete(key);
      kept.set(key, hit);
      if (kept.size > max) kept.delete(kept.keys().next().value!);
      return hit;
    },
  };
}

const readVersion = async (db: Db) => (await db.execute<{ v: string | null }>(sql`select max(catalog_version) as v from film`)).rows[0]?.v ?? 'unknown';

/** Builds a runtime over an open database. The server builds one; tests build one per suite. */
export async function createRuntime(opts: {
  db: Db;
  source: CandidateSource;
  cookieSecret: string;
  loadEmbedder: () => Promise<Embedder>;
  llm?: Llm | null;
  handle?: Pick<DbHandle, 'dataDir'> | null;
  /** Builds the source again after a catalog change; absent when the source reads the database live. */
  rebuildSource?: () => Promise<CandidateSource>;
  /** The cache `source` keeps its scales in, for the start warm-up. */
  scaleCache?: ScaleCache | null;
}): Promise<Runtime> {
  let version = await readVersion(opts.db);
  let source = opts.source;
  let state: ModelState = 'idle';
  let model: Promise<Embedder> | null = null;
  const load = async () => {
    state = 'loading';
    const e = await opts.loadEmbedder();
    // The parser embeds the mood and axis prompts once; doing it here keeps the first request fast.
    await parseText('a warm, slow film', { embedder: e, names: NO_NAMES });
    state = 'ready';
    return e;
  };
  const embedder = () =>
    (model ??= load().catch((err: unknown) => {
      state = 'unavailable';
      model = null;
      throw err;
    }));
  // Many changes in a row (a job adding titles) mark the index stale once; the next search rebuilds it.
  let index: Promise<SearchIndex> | null = null;
  const searchIndex = () =>
    (index ??= loadIndex(opts.db).catch((err: unknown) => {
      index = null;
      throw err;
    }));
  const counts = cachedByRule((rule) => themeCounts(opts.db, rule));
  const admitted = cachedByRule((rule): Promise<ReadonlySet<string>> => admittedIds(opts.db, rule), ADMITTED_KEPT);
  let revision = 0;
  const invalidateIndex = () => {
    revision++;
    index = null;
    counts.clear();
    admitted.clear();
  };
  return {
    db: opts.db,
    handle: opts.handle ?? null,
    get source() {
      return source;
    },
    sourceInMemory: opts.rebuildSource != null,
    get catalogVersion() {
      return version;
    },
    get revision() {
      return revision;
    },
    cookieSecret: opts.cookieSecret,
    llm: opts.llm ?? null,
    embedder,
    modelState: () => state,
    searchIndex,
    themeCounts: counts.get,
    admitted: admitted.get,
    invalidateIndex,
    answered: new Map(),
    taps: new Map(),
    scaleCache: opts.scaleCache ?? null,
    async refreshCatalog() {
      try {
        version = await readVersion(opts.db);
        if (opts.rebuildSource) source = await opts.rebuildSource();
      } finally {
        // Also when a read fails: the films an age rule admitted before the change must not stay.
        invalidateIndex();
      }
    },
  };
}

export const SECRET_FILE = fromRoot('data', 'secret');

/** The shortest secret, the same as for COOKIE_SECRET in `config/env.ts`. */
const MIN_SECRET_LENGTH = 32;

/**
 * COOKIE_SECRET, else a random per-install secret kept in `data/secret` (git-ignored). The file gets
 * its name only when it is complete, and the first writer wins, so every process reads one secret.
 * A damaged file is an error and stays as it is: a new secret would cut every browser off from its profile.
 */
export function cookieSecret(fromEnv: string | undefined, file = SECRET_FILE): string {
  if (fromEnv) return fromEnv;
  const secret = readSecret(file) ?? publishSecret(file);
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`The cookie secret in ${file} has fewer than ${MIN_SECRET_LENGTH} characters. Put the file back from a copy. Without a copy, delete it: a new one is made, and no browser can open its earlier profile.`);
  }
  return secret;
}

function readSecret(file: string): string | null {
  try {
    return readFileSync(file, 'utf8').trim();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Gives a new secret its file, or the one of the process that was first. */
function publishSecret(file: string): string {
  mkdirSync(dirname(file), { recursive: true });
  const draft = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    writeFileSync(draft, `${randomBytes(32).toString('hex')}\n`, { mode: 0o600, flag: 'wx' });
    // A link never replaces a file that is there.
    linkSync(draft, file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  } finally {
    rmSync(draft, { force: true });
  }
  return readFileSync(file, 'utf8').trim();
}

interface Shared {
  runtime?: Promise<Runtime>;
  handle?: DbHandle;
}

/**
 * The process-wide state lives on `globalThis`: PGlite allows one client per data folder, and
 * Next.js may evaluate this module more than once (dev reloads, separate route bundles).
 */
const shared: Shared = ((globalThis as Record<symbol, Shared>)[Symbol.for('cinematch.server')] ??= {});

/** Jobs left `running` by a server that stopped; called when the database opens. */
export async function interruptRunningJobs(db: Db): Promise<number> {
  const res = await db.execute(sql`
    update admin_job set status = 'interrupted', error = 'The server stopped during this job.', finished_at = now()
    where status = 'running' returning id`);
  return res.rows.length;
}

let signalsHooked = false;

async function openRuntime(): Promise<Runtime> {
  const env = loadEnv();
  // Before the database: a damaged file must not leave an open one behind at every request.
  const secret = cookieSecret(env.COOKIE_SECRET);
  const dataDir = pgliteDir(env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
  // Next.js sets PORT to the port it listens on. Written before the folder opens, so no command opens it meanwhile.
  if (dataDir && process.env.PORT) writeServerMarker(dataDir, Number(process.env.PORT));
  const handle = await openDb(env.DATABASE_URL).catch((err: unknown) => {
    if (dataDir) removeServerMarker(dataDir);
    throw err;
  });
  shared.handle = handle;
  if (!signalsHooked) {
    signalsHooked = true;
    const close = () => void (shared.handle?.close() ?? Promise.resolve()).finally(() => process.exit(0));
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
    // Next.js handles the signals too and may exit first, so the marker goes at the exit itself.
    if (dataDir) process.once('exit', () => removeServerMarker(dataDir));
  }
  console.log(`[cinematch] database open (${env.DATABASE_URL ?? 'pglite:data/pglite'}, pid ${process.pid})`);
  await interruptRunningJobs(handle.db);
  const backend = env.VECTOR_BACKEND ?? 'pgvector';
  const scaleCache = backend === 'pgvector' ? createScaleCache() : null;
  return createRuntime({
    db: handle.db,
    handle,
    source: await createCandidateSource(handle.db, backend, scaleCache ?? undefined),
    scaleCache,
    ...(backend === 'memory' ? { rebuildSource: () => createCandidateSource(handle.db, backend) } : {}),
    cookieSecret: secret,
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

/**
 * Closes the database, runs `fn` on the closed data folder (a restore), and opens it again,
 * behind the maintenance gate: requests in flight finish first, new API requests answer 503, and
 * page renders wait for the new runtime. The folder is reopened also when `fn` throws.
 */
export async function swapDatabase(fn: (dataDir: string) => Promise<void>, timeoutMs?: number): Promise<Runtime> {
  const rt = await getRuntime();
  const dataDir = rt.handle?.dataDir;
  if (!dataDir || !shared.handle) throw new Error('Only a PGlite data folder can be swapped.');
  return behindGate(async () => {
    // Page renders that ask for the runtime now wait for the reopened one.
    let resolveNext!: (rt: Runtime) => void;
    let rejectNext!: (err: unknown) => void;
    const waiting = new Promise<Runtime>((resolve, reject) => ((resolveNext = resolve), (rejectNext = reject)));
    waiting.catch(() => {});
    shared.runtime = waiting;
    await shared.handle!.close();
    shared.handle = undefined;
    let failure: unknown = null;
    try {
      await fn(dataDir);
    } catch (err) {
      failure = err;
    }
    let next: Runtime;
    try {
      next = await openRuntime();
    } catch (err) {
      shared.runtime = undefined;
      rejectNext(err);
      throw err;
    }
    shared.runtime = Promise.resolve(next);
    resolveNext(next);
    if (failure) throw failure;
    return next;
  }, timeoutMs);
}

/** How long the server waits after start before it warms the scales: the first requests go first. */
const SCALE_WARM_AFTER_MS = 10_000;
/** Liked films measured per query while warming, so a request waits at most one small query. */
const SCALE_WARM_CHUNK = 4;

/**
 * Measures the scales of the films the stored profiles like, through `source` and so into its
 * cache, a few films per query. Resolves the number of films.
 */
export async function warmScales(db: Db, source: CandidateSource): Promise<number> {
  const vectors = await filmVectors(db, await likedFilmIds(db));
  const refs = [...vectors.keys()].sort(compareQids).map((id) => ({ vector: vectors.get(id)!, film: true }));
  for (let i = 0; i < refs.length; i += SCALE_WARM_CHUNK) await source.similarityScales(refs.slice(i, i + SCALE_WARM_CHUNK));
  return refs.length;
}

/**
 * Opens the database, builds the title index and loads the model in the background, so the first
 * request is fast. After a short idle it warms the scales of the liked films in one background batch.
 * It also deletes TMDB rows and film images that are too old.
 */
export function warmUp(): void {
  getRuntime()
    .then((rt) => trySweepFilmImages(rt.db))
    .catch(() => {});
  getRuntime()
    .then((rt) => {
      if (!rt.scaleCache) return;
      setTimeout(() => {
        const started = performance.now();
        warmScales(rt.db, rt.source).then(
          (n) => console.log(`[cinematch] scales of ${n} liked films ready in ${Math.round(performance.now() - started)} ms`),
          (err: unknown) => console.warn(`[cinematch] scale warm-up: ${err instanceof Error ? err.message : String(err)}`),
        );
      }, SCALE_WARM_AFTER_MS).unref();
    })
    .catch(() => {});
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

