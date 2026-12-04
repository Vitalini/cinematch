import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cacheDir, cacheRoot, FIXTURE_CACHE_ROOT } from '../cache-root.ts';
import { jsonFileCache, RecordedCacheError } from '../http-cache.ts';
import type { Row, WikidataClient } from '../wikidata/client.ts';
import { checkedClosure, MIN_CLOSURE_GENRES } from '../wikidata/ingest.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('the cache root', () => {
  it('is data/cache, another folder when named, and its own folder while recorded answers are on', () => {
    expect(cacheRoot({})).toBe(join('data', 'cache'));
    expect(cacheDir('wikidata', { CINEMATCH_CACHE_ROOT: 'data/plan-b/cache-live' })).toBe(join('data', 'plan-b', 'cache-live', 'wikidata'));
    expect(cacheRoot({ CINEMATCH_HTTP_FIXTURES: 'e2e/fixtures/admin-http.json', CINEMATCH_CACHE_ROOT: 'data/cache' })).toBe(FIXTURE_CACHE_ROOT);
  });
});

describe('a cache entry from recorded answers', () => {
  const entry = (dir: string) => {
    const cache = jsonFileCache(dir);
    cache.set('labels', [{ item: 'Q900000601', labelEn: 'Die Hard Fixture' }]);
    return cache;
  };

  it('is refused in a real cache and read in the recorded-answers folder', () => {
    const real = mkdtempSync(join(tmpdir(), 'cinematch-cache-'));
    dirs.push(real);
    expect(() => entry(real).get('labels')).toThrow(RecordedCacheError);

    const recorded = join(FIXTURE_CACHE_ROOT, `test-${process.pid}`);
    dirs.push(recorded);
    expect(entry(recorded).get('labels')).toEqual([{ item: 'Q900000601', labelEn: 'Die Hard Fixture' }]);
  });

  it('leaves real ids alone', () => {
    const real = mkdtempSync(join(tmpdir(), 'cinematch-cache-'));
    dirs.push(real);
    writeFileSync(join(real, 'x.json'), '[]');
    const cache = jsonFileCache(real);
    cache.set('labels', [{ item: 'Q105598', labelEn: 'Die Hard' }]);
    expect(cache.get('labels')).toEqual([{ item: 'Q105598', labelEn: 'Die Hard' }]);
  });
});

describe('the genre closure of a build', () => {
  const client = (genres: number): WikidataClient => ({
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(): Promise<Row[]> {
      return Array.from({ length: genres }, (_, i) => ({ genre: `Q${1000 + i}`, root: 'Q130232' }));
    },
  });

  it('is refused when it is too small to be real', async () => {
    await expect(checkedClosure(client(12))).rejects.toThrow(/12 genres, fewer than 200/);
    expect((await checkedClosure(client(MIN_CLOSURE_GENRES))).size).toBe(MIN_CLOSURE_GENRES);
  });
});
