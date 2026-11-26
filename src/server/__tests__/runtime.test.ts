import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { adminJob } from '../../db/schema.ts';
import { createMemoryBackedSource, createPgSource } from '../candidates.ts';
import { behindGate, gated, maintenance } from '../gate.ts';
import { createRuntime, interruptRunningJobs } from '../runtime.ts';
import { queryIndex } from '../search.ts';

const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM)) };

let h: DbHandle;
beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
}, 60_000);
afterAll(async () => {
  await h.close();
});

const runtime = (memory = false) =>
  createRuntime({
    db: h.db,
    source: createPgSource(h.db),
    cookieSecret: 'test-secret-test-secret-test-secret',
    loadEmbedder: async () => stubEmbedder,
    ...(memory ? { rebuildSource: () => createMemoryBackedSource(h.db) } : {}),
  });
const ok = () => new Response('ok');

describe('the runtime follows catalog changes', () => {
  it('reads a new catalog version and rebuilds a memory source on refresh', async () => {
    const rt = await runtime(true);
    const before = rt.source;
    await h.db.execute(sql`update film set catalog_version = 'v-next' where id = 'Q190525'`);
    expect(rt.catalogVersion).not.toBe('v-next');
    await rt.refreshCatalog();
    expect(rt.catalogVersion).toBe('v-next');
    expect(rt.source).not.toBe(before);
  });

  it('finds a newly inserted title after the index is invalidated', async () => {
    const rt = await runtime();
    expect(queryIndex(await rt.searchIndex(), 'Zyzzyva Nights', { limit: 5 })).toEqual([]);
    await h.db.execute(sql`insert into tv_series (id, title) values ('Q999000777', 'Zyzzyva Nights')`);
    expect(queryIndex(await rt.searchIndex(), 'Zyzzyva Nights', { limit: 5 })).toEqual([]);
    rt.invalidateIndex();
    expect(queryIndex(await rt.searchIndex(), 'Zyzzyva Nights', { limit: 5 }).map((x) => x.id)).toEqual(['Q999000777']);
  });

  it('marks jobs left running as interrupted', async () => {
    await h.db.insert(adminJob).values({ kind: 'sleep', status: 'running' });
    expect(await interruptRunningJobs(h.db)).toBe(1);
    const [row] = await h.db.select().from(adminJob);
    expect(row).toMatchObject({ status: 'interrupted', error: 'The server stopped during this job.' });
  });
});

describe('the maintenance gate', () => {
  it('lets a request in flight finish before the swap runs, and answers 503 during it', async () => {
    const order: string[] = [];
    let release!: () => void;
    const slow = gated(async () => {
      await new Promise<void>((r) => (release = r));
      order.push('request');
      return ok();
    });
    const swap = behindGate(async () => {
      order.push('swap');
      expect((await gated(async () => ok())).status).toBe(503);
    });
    expect(maintenance()).toBe(true);
    expect((await gated(async () => ok())).status).toBe(503);
    release();
    await Promise.all([slow, swap]);
    expect(order).toEqual(['request', 'swap']);
    expect(maintenance()).toBe(false);
    expect((await gated(async () => ok())).status).toBe(200);
  });

  it('cancels the swap and lowers the gate when requests do not drain in time', async () => {
    let release!: () => void;
    const stuck = gated(async () => {
      await new Promise<void>((r) => (release = r));
      return ok();
    });
    let ran = false;
    await expect(
      behindGate(async () => {
        ran = true;
      }, 50),
    ).rejects.toThrow(/cancelled/);
    expect(ran).toBe(false);
    expect(maintenance()).toBe(false);
    release();
    await stuck;
  });
});
