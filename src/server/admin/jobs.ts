import { desc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { adminJob, type JobProgress, type JobStatus } from '../../db/schema.ts';
import { writeStep } from '../../data/setup-state.ts';
import type { Runtime } from '../runtime.ts';
import { AdminError, parseOr400 } from './http.ts';

/**
 * Catalog jobs run inside the server, one at a time: the server holds the only database client.
 * A job is a row in `admin_job` plus an in-memory record with its log tail and progress, flushed
 * to the row at most every 2 s and at the end. A job stops at its next log, progress or yield
 * point after a cancel.
 */

export const LOG_LINES = 200;
const FLUSH_MS = 2000;

export class JobCancelled extends Error {
  constructor() {
    super('Cancelled.');
  }
}

export interface JobContext {
  readonly id: string;
  /** The runtime the job works on; a restore replaces it. */
  rt: Runtime;
  readonly signal: AbortSignal;
  log(line: string): void;
  progress(phase: string, done: number, total: number | null): void;
  /** Lets requests run between batches; throws when the job was cancelled. */
  yieldToLoop(): Promise<void>;
  /** Names the setup step now running, so a failure marks it `failed` as the CLI does. */
  step(name: string): void;
}

export interface JobKind<P> {
  label: string;
  params: z.ZodType<P>;
  needsModel: boolean;
  network: boolean;
  /** Refresh the runtime (catalog version, index, memory source) after the job. */
  changesCatalog: boolean;
  run(ctx: JobContext, params: P): Promise<unknown>;
}

export interface JobView {
  id: string;
  kind: string;
  label: string;
  params: unknown;
  status: JobStatus;
  progress: JobProgress | null;
  log: string[];
  result: unknown;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

interface Active {
  view: JobView;
  controller: AbortController;
  ctx: JobContext;
  lastFlush: number;
  timer: NodeJS.Timeout | null;
  done: Promise<void>;
}

interface RunnerState {
  kinds: Map<string, JobKind<unknown>>;
  active: Active | null;
  last: JobView | null;
  beforeCatalogJob: ((ctx: JobContext) => Promise<void>) | null;
}

// On `globalThis`: Next.js may load this module once per route bundle, and every copy must see the same runner.
const state: RunnerState = ((globalThis as Record<symbol, RunnerState>)[Symbol.for('cinematch.jobs')] ??= { kinds: new Map(), active: null, last: null, beforeCatalogJob: null });

/** Runs before a catalog-changing job whose params ask for `backupFirst` (the automatic backup). */
export function setBeforeCatalogJob(fn: (ctx: JobContext) => Promise<void>): void {
  state.beforeCatalogJob = fn;
}

export function registerJobKind<P>(name: string, kind: JobKind<P>): void {
  state.kinds.set(name, kind as JobKind<unknown>);
}

export const jobKinds = () => state.kinds;

const iso = (d: Date | string | null) => (d == null ? null : new Date(d).toISOString());

type JobRow = typeof adminJob.$inferSelect;
const viewOf = (r: JobRow): JobView => ({
  id: r.id,
  kind: r.kind,
  label: state.kinds.get(r.kind)?.label ?? r.kind,
  params: r.params,
  status: r.status,
  progress: r.progress ?? null,
  log: r.log,
  result: r.result ?? null,
  error: r.error,
  createdAt: iso(r.createdAt)!,
  startedAt: iso(r.startedAt),
  finishedAt: iso(r.finishedAt),
});

async function flush(a: Active, db: Db): Promise<void> {
  if (a.timer) clearTimeout(a.timer);
  a.timer = null;
  a.lastFlush = Date.now();
  const v = a.view;
  await db
    .update(adminJob)
    .set({ status: v.status, progress: v.progress, log: v.log, result: v.result, error: v.error, heartbeatAt: sql`now()`, finishedAt: v.finishedAt ? new Date(v.finishedAt) : null })
    .where(eq(adminJob.id, v.id));
}

function scheduleFlush(a: Active): void {
  if (a.timer) return;
  a.timer = setTimeout(() => void flush(a, a.ctx.rt.db).catch(() => {}), Math.max(0, FLUSH_MS - (Date.now() - a.lastFlush)));
  a.timer.unref?.();
}

const firstLine = (err: unknown) => (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 500);

/** Starts a job without awaiting it. A second start while one runs answers 409 `job_running`. */
export async function startJob(rt: Runtime, kindName: string, rawParams: unknown): Promise<JobView> {
  const kind = state.kinds.get(kindName);
  if (!kind) throw new AdminError(400, 'invalid_request', `Unknown job kind "${kindName}".`);
  const params = parseOr400(kind.params, rawParams ?? {});
  const running = () => new AdminError(409, 'job_running', `"${state.active?.view.label ?? 'A job'}" is running. Wait for it or cancel it.`, { running: state.active?.view.kind ?? null });
  if (state.active) throw running();
  if (kind.needsModel) {
    try {
      await rt.embedder();
    } catch {
      throw new AdminError(409, 'model_unavailable', 'This job needs the embedding model. Run `npm run model:fetch` first.');
    }
  }
  let row: JobRow;
  try {
    [row] = (await rt.db.insert(adminJob).values({ kind: kindName, params, status: 'running', startedAt: sql`now()`, heartbeatAt: sql`now()` }).returning()) as [JobRow];
  } catch {
    // The partial unique index: another start won the race.
    throw running();
  }
  if (state.active) throw running();

  const controller = new AbortController();
  const check = () => {
    if (controller.signal.aborted) throw new JobCancelled();
  };
  const view = viewOf(row);
  let stepName: string | null = null;
  const a: Active = { view, controller, lastFlush: Date.now(), timer: null, done: Promise.resolve(), ctx: null as unknown as JobContext };
  a.ctx = {
    id: row.id,
    rt,
    signal: controller.signal,
    log(line) {
      check();
      view.log = [...view.log.slice(-(LOG_LINES - 1)), line];
      scheduleFlush(a);
    },
    progress(phase, done, total) {
      check();
      view.progress = { phase, done, total };
      scheduleFlush(a);
    },
    async yieldToLoop() {
      check();
      await new Promise((resolve) => setImmediate(resolve));
      check();
    },
    step(name) {
      stepName = name;
    },
  };
  state.active = a;
  a.done = (async () => {
    try {
      if (kind.changesCatalog && (params as { backupFirst?: boolean }).backupFirst && state.beforeCatalogJob) await state.beforeCatalogJob(a.ctx);
      view.result = (await kind.run(a.ctx, params)) ?? null;
      view.status = 'done';
    } catch (err) {
      view.status = err instanceof JobCancelled ? 'cancelled' : 'failed';
      if (view.status === 'failed') view.error = firstLine(err);
      if (stepName) await writeStep(a.ctx.rt.db, stepName, 'failed').catch(() => {});
    }
    view.finishedAt = new Date().toISOString();
    if (kind.changesCatalog) await a.ctx.rt.refreshCatalog().catch((err: unknown) => console.error('[cinematch] refresh after job', firstLine(err)));
    await flush(a, a.ctx.rt.db).catch((err: unknown) => console.error('[cinematch] job flush', firstLine(err)));
    state.last = view;
    state.active = null;
  })();
  return view;
}

export function cancelJob(id: string): boolean {
  if (state.active?.view.id !== id) return false;
  state.active.controller.abort();
  return true;
}

/** The running job, else the last one that finished in this process, from memory. */
export const currentJob = (): JobView | null => state.active?.view ?? state.last;

/** Waits for the running job to end (tests and the restore hand-over). */
export const settled = async () => state.active?.done;

export async function listJobs(db: Db, limit = 20): Promise<JobView[]> {
  const rows = await db.select().from(adminJob).orderBy(desc(adminJob.createdAt)).limit(limit);
  return rows.map((r) => (state.active?.view.id === r.id ? state.active.view : viewOf(r)));
}

export async function getJob(db: Db, id: string): Promise<JobView | null> {
  if (state.active?.view.id === id) return state.active.view;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const [row] = await db.select().from(adminJob).where(eq(adminJob.id, id));
  return row ? viewOf(row) : null;
}
