import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { adminJob } from '../../db/schema.ts';
import { createMemoryBackedSource, createPgSource } from '../candidates.ts';
import { behindGate, gated, maintenance } from '../gate.ts';
import { cookieSecret, createRuntime, interruptRunningJobs, warmScales } from '../runtime.ts';
import { createScaleCache } from '../scale-cache.ts';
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

  it('keeps the admitted films of the last four rules, until the catalog changes', async () => {
    const rt = await runtime();
    const teen = (teenAge: number) => ({ kids: false, childAge: null, teenAge });
    const first = rt.admitted(teen(12));
    expect(rt.admitted(teen(12))).toBe(first);
    expect((await first).size).toBeGreaterThan(0);
    const second = rt.admitted(teen(13));
    await Promise.all([14, 15].map((age) => rt.admitted(teen(age))));
    // Used again, so the fifth rule takes the place of the second one.
    expect(rt.admitted(teen(12))).toBe(first);
    await rt.admitted(teen(16));
    expect(rt.admitted(teen(12))).toBe(first);
    expect(rt.admitted(teen(13))).not.toBe(second);
    await rt.refreshCatalog();
    const fresh = rt.admitted(teen(12));
    expect(fresh).not.toBe(first);
    expect(rt.admitted({ ...teen(12), untaggedBefore: '1990-01-01' })).not.toBe(fresh);
    const failing = vi.spyOn(h.db, 'execute').mockRejectedValueOnce(new Error('connection lost'));
    await expect(rt.refreshCatalog()).rejects.toThrow('connection lost');
    failing.mockRestore();
    expect(rt.admitted(teen(12))).not.toBe(fresh);
  });

  it('keeps no failed load of the admitted films, and drops no newer one with it', async () => {
    const rt = await runtime();
    const rule = { kids: false, childAge: null, teenAge: 15 };
    const failing = vi.spyOn(h.db, 'execute').mockRejectedValueOnce(new Error('connection lost'));
    const failed = rt.admitted(rule);
    rt.invalidateIndex();
    const next = rt.admitted(rule);
    await expect(failed).rejects.toThrow('connection lost');
    expect(rt.admitted(rule)).toBe(next);
    failing.mockRejectedValueOnce(new Error('connection lost'));
    rt.invalidateIndex();
    await expect(rt.admitted(rule)).rejects.toThrow('connection lost');
    expect((await rt.admitted(rule)).size).toBeGreaterThan(0);
    failing.mockRestore();
  });

  it('marks jobs left running as interrupted', async () => {
    await h.db.insert(adminJob).values({ kind: 'sleep', status: 'running' });
    expect(await interruptRunningJobs(h.db)).toBe(1);
    const [row] = await h.db.select().from(adminJob);
    expect(row).toMatchObject({ status: 'interrupted', error: 'The server stopped during this job.' });
  });
});

describe('the scale warm-up', () => {
  it('measures the films stored profiles like now into the cache, a few per query', async () => {
    const films = (await h.db.execute<{ id: string }>(sql`select film_id as id from film_embedding order by substring(film_id from 2)::bigint limit 7`)).rows.map((r) => r.id);
    const [a, b] = ['00000000-0000-4000-8000-00000000aa01', '00000000-0000-4000-8000-00000000aa02'];
    await h.db.execute(sql`insert into profile (id) values (${a}), (${b})`);
    const react = (p: string, film: string, kind: string, rating: number | null, at: string) =>
      h.db.execute(sql`insert into reaction (profile_id, film_id, kind, rating, created_at) values (${p}, ${film}, ${kind}, ${rating}, ${at}::timestamptz)`);
    await react(a, films[0]!, 'love', null, '2026-01-01');
    await react(a, films[1]!, 'seen', 9, '2026-01-01');
    await react(a, films[2]!, 'seen', 7, '2026-01-01');
    await react(a, films[3]!, 'love', null, '2026-01-01');
    await react(a, films[3]!, 'dislike', null, '2026-01-02');
    await react(b, films[0]!, 'love', null, '2026-01-01');
    await react(b, films[4]!, 'watchlist', null, '2026-01-01');
    await react(b, films[5]!, 'seen', 8, '2026-01-01');
    try {
      const cache = createScaleCache();
      const source = createPgSource(h.db, cache);
      const measured: number[] = [];
      const counting = { ...source, similarityScales: (refs: Parameters<typeof source.similarityScales>[0]) => (measured.push(refs.length), source.similarityScales(refs)) };
      expect(await warmScales(h.db, counting)).toBe(3);
      expect(measured.every((n) => n <= 4)).toBe(true);
      expect(cache.size).toBe(3);
      // A request with those liked films measures nothing.
      const refs = (await source.films([films[0]!, films[1]!, films[5]!])).map((f) => ({ vector: f.embedding, film: true }));
      const misses: number[] = [];
      const plain = createPgSource(h.db);
      expect(await cache.scales(h.db, refs, (m) => (misses.push(m.length), plain.similarityScales(m)))).toEqual(await plain.similarityScales(refs));
      expect(misses).toEqual([]);
    } finally {
      await h.db.execute(sql`delete from profile where id in (${a}, ${b})`);
    }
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

describe('the cookie secret file', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cm-secret-'));
    file = join(dir, 'secret');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('makes a missing file once, for its owner only, and then leaves it alone', () => {
    const secret = cookieSecret(undefined, file);
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const before = statSync(file);
    expect(cookieSecret(undefined, file)).toBe(secret);
    expect(statSync(file)).toMatchObject({ ino: before.ino, mtimeMs: before.mtimeMs });
    expect(readdirSync(dir)).toEqual(['secret']);
  });

  it('keeps the secret of an earlier version, and COOKIE_SECRET wins over the file', () => {
    writeFileSync(file, `${'a'.repeat(64)}\n`);
    expect(cookieSecret(undefined, file)).toBe('a'.repeat(64));
    expect(cookieSecret('b'.repeat(32), file)).toBe('b'.repeat(32));
    expect(readFileSync(file, 'utf8')).toBe(`${'a'.repeat(64)}\n`);
  });

  it.each([['empty', ''], ['short', `${'a'.repeat(31)}\n`]])('refuses a file that is %s, names it and does not replace it', (_, content) => {
    writeFileSync(file, content);
    expect(() => cookieSecret(undefined, file)).toThrow(file);
    expect(readFileSync(file, 'utf8')).toBe(content);
    expect(readdirSync(dir)).toEqual(['secret']);
  });

  it('is read before the database opens, so a damaged one leaves no open database behind', async () => {
    writeFileSync(file, '');
    const openDb = vi.fn(() => Promise.reject(new Error('opened')));
    vi.resetModules();
    vi.doMock('../../paths.ts', async (load) => ({ ...(await load<typeof import('../../paths.ts')>()), fromRoot: (...parts: string[]) => join(dir, ...parts.slice(1)) }));
    vi.doMock('../../config/env.ts', () => ({ loadEnv: () => ({ DATABASE_URL: 'memory:' }) }));
    vi.doMock('../../db/client.ts', async (load) => ({ ...(await load<typeof import('../../db/client.ts')>()), openDb }));
    try {
      const { getRuntime } = await import('../runtime.ts');
      await expect(getRuntime()).rejects.toThrow(file);
      expect(openDb).not.toHaveBeenCalled();
    } finally {
      for (const path of ['../../paths.ts', '../../config/env.ts', '../../db/client.ts']) vi.doUnmock(path);
      vi.resetModules();
    }
  });

  it('gives several processes that ask at once the same secret', async () => {
    // Each process loads the module first and then asks for the same missing files, so they meet at many of them.
    const files = Array.from({ length: 50 }, (_, i) => join(dir, `secret-${i}`));
    const script = `
      const { cookieSecret } = await import(${JSON.stringify(new URL('../runtime.ts', import.meta.url).href)});
      process.stdin.once('data', () => {
        process.stdout.write(JSON.stringify(${JSON.stringify(files)}.map((file) => cookieSecret(undefined, file))), () => process.exit(0));
      });
      process.stdout.write('ready');`;
    const children = Array.from({ length: 4 }, () => spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], { stdio: ['pipe', 'pipe', 'inherit'] }));
    try {
      const outputs = children.map(async (child) => {
        let out = '';
        for await (const chunk of child.stdout) out += String(chunk);
        return JSON.parse(out.slice('ready'.length)) as string[];
      });
      await Promise.all(children.map((child) => new Promise((resolve) => child.stdout.once('data', resolve))));
      for (const child of children) child.stdin.write('go');
      const answers = await Promise.all(outputs);
      expect(answers).toEqual(Array(children.length).fill(files.map((f) => readFileSync(f, 'utf8').trim())));
      expect(readdirSync(dir)).toHaveLength(files.length);
    } finally {
      for (const child of children) child.kill();
    }
  });
});
