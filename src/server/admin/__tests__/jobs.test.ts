import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../../data/embed/model.ts';
import { readStep } from '../../../data/setup-state.ts';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { adminJob } from '../../../db/schema.ts';
import { createPgSource } from '../../candidates.ts';
import { createRuntime, type Runtime } from '../../runtime.ts';
import { AdminError } from '../http.ts';
import { cancelJob, currentJob, LOG_LINES, registerJobKind, settled, startJob } from '../jobs.ts';

const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM)) };

let h: DbHandle;
let rt: Runtime;
let release: (() => void) | null = null;

beforeAll(async () => {
  h = await openDb('memory:');
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stubEmbedder });
  const base = { needsModel: false, network: false, changesCatalog: false };
  registerJobKind('t-wait', {
    ...base,
    label: 'Wait',
    params: z.object({ lines: z.number().int().default(1) }),
    async run(ctx, { lines }) {
      for (let i = 1; i <= lines; i++) ctx.log(`line ${i}`);
      ctx.progress('waiting', 1, 2);
      await new Promise<void>((r) => (release = r));
      ctx.log('after the wait');
      return { ok: true };
    },
  });
  registerJobKind('t-fail', {
    ...base,
    label: 'Fail',
    params: z.object({}),
    async run(ctx) {
      ctx.step('embed');
      throw new Error('Wikidata said no.\nstack line');
    },
  });
  registerJobKind('t-catalog', { ...base, changesCatalog: true, label: 'Catalog', params: z.object({}), run: async () => ({}) });
}, 60_000);
afterAll(async () => {
  await h.close();
});

const rowOf = async (id: string) => (await h.db.select().from(adminJob).where(eq(adminJob.id, id)))[0]!;
const waitFor = async (check: () => Promise<boolean>, ms = 3000) => {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
};

describe('the job runner', () => {
  it('starts a job, refuses a second start, flushes progress and the log, and finishes', async () => {
    const job = await startJob(rt, 't-wait', { lines: LOG_LINES + 50 });
    expect(job).toMatchObject({ kind: 't-wait', status: 'running' });
    expect((await rowOf(job.id)).status).toBe('running');
    await expect(startJob(rt, 't-fail', {})).rejects.toMatchObject({ status: 409, code: 'job_running', extra: { running: 't-wait' } });
    await waitFor(async () => (await rowOf(job.id)).log.length > 0);
    const row = await rowOf(job.id);
    expect(row.progress).toEqual({ phase: 'waiting', done: 1, total: 2 });
    expect(row.log).toHaveLength(LOG_LINES);
    expect(row.log.at(-1)).toBe(`line ${LOG_LINES + 50}`);
    release!();
    await settled();
    expect(await rowOf(job.id)).toMatchObject({ status: 'done', result: { ok: true } });
    expect(currentJob()).toMatchObject({ id: job.id, status: 'done' });
  });

  it('refuses a second running row in the database even when memory has none', async () => {
    const [other] = await h.db.insert(adminJob).values({ kind: 'elsewhere', status: 'running' }).returning();
    await expect(startJob(rt, 't-catalog', {})).rejects.toBeInstanceOf(AdminError);
    await h.db.update(adminJob).set({ status: 'done' }).where(eq(adminJob.id, other!.id));
  });

  it('stops a cancelled job at its next log line', async () => {
    const job = await startJob(rt, 't-wait', {});
    await waitFor(async () => release != null);
    expect(cancelJob(job.id)).toBe(true);
    release!();
    await settled();
    const row = await rowOf(job.id);
    expect(row.status).toBe('cancelled');
    expect(row.log).not.toContain('after the wait');
  });

  it('ends a throwing job as failed with its first line and marks its setup step failed', async () => {
    const job = await startJob(rt, 't-fail', {});
    await settled();
    expect(await rowOf(job.id)).toMatchObject({ status: 'failed', error: 'Wikidata said no.' });
    expect((await readStep(h.db, 'embed'))?.status).toBe('failed');
  });

  it('refreshes the runtime after a catalog job', async () => {
    const spy = vi.spyOn(rt, 'refreshCatalog');
    await startJob(rt, 't-catalog', {});
    await settled();
    expect(spy).toHaveBeenCalledOnce();
  });

  it('refuses unknown kinds and bad params with 400', async () => {
    await expect(startJob(rt, 'nope', {})).rejects.toMatchObject({ status: 400 });
    await expect(startJob(rt, 't-wait', { lines: 'x' })).rejects.toMatchObject({ status: 400, code: 'invalid_request' });
  });
});
