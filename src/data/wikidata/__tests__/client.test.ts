import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createWikidataClient, defaultUserAgent, QueryTimeoutError, RateLimitError, retryAfterMs } from '../client.ts';

const ok = (bindings: unknown[]) =>
  new Response(JSON.stringify({ results: { bindings } }), { status: 200, headers: { 'content-type': 'application/json' } });
const tooMany = (retryAfter?: string) =>
  new Response('slow down', { status: 429, headers: retryAfter ? { 'retry-after': retryAfter } : {} });

function fakeFetch(responses: Response[]) {
  const calls: RequestInit[] = [];
  const fn = (async (_url: string, init: RequestInit) => {
    calls.push(init);
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next;
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe('wikidata client', () => {
  it('waits for Retry-After on 429, then succeeds', async () => {
    const waits: number[] = [];
    const f = fakeFetch([tooMany('2'), ok([{ film: { value: 'http://www.wikidata.org/entity/Q42' } }])]);
    const client = createWikidataClient({ fetch: f.fn, sleep: async (ms) => void waits.push(ms), userAgent: 'test/1' });
    expect(await client.query('SELECT 1')).toEqual([{ film: 'Q42' }]);
    expect(waits).toEqual([2000]);
    expect(client.stats.rateLimited).toBe(1);
  });

  it('reports a body cut off after a 200 as a timeout, so the caller can split the query', async () => {
    const f = fakeFetch([new Response('{"results": {"bindings": [', { status: 200 })]);
    const client = createWikidataClient({ fetch: f.fn, sleep: async () => {}, userAgent: 'test/1' });
    await expect(client.query('SELECT 1')).rejects.toBeInstanceOf(QueryTimeoutError);
  });

  it('stops after 3 consecutive 429 responses', async () => {
    const f = fakeFetch([tooMany('1'), tooMany('1'), tooMany('1'), ok([])]);
    const client = createWikidataClient({ fetch: f.fn, sleep: async () => {}, userAgent: 'test/1' });
    await expect(client.query('SELECT 1')).rejects.toBeInstanceOf(RateLimitError);
    expect(f.calls).toHaveLength(3);
  });

  it('sends the User-Agent and a POST form body', async () => {
    const f = fakeFetch([ok([])]);
    await createWikidataClient({ fetch: f.fn, userAgent: 'CineMatch/0 (repo)' }).query('SELECT ?x WHERE {}');
    const init = f.calls[0]!;
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['User-Agent']).toBe('CineMatch/0 (repo)');
    expect(String(init.body)).toContain('query=SELECT');
  });

  it('runs queries one at a time', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const fn = (async () => {
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return ok([]);
    }) as unknown as typeof fetch;
    const client = createWikidataClient({ fetch: fn, userAgent: 'test/1' });
    await Promise.all([client.query('a'), client.query('b'), client.query('c')]);
    expect(maxInFlight).toBe(1);
  });

  it('serves a repeated query from the cache', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cinematch-wdqs-'));
    try {
      const f = fakeFetch([ok([{ x: { value: '1' } }])]);
      const client = createWikidataClient({ fetch: f.fn, userAgent: 'test/1', cacheDir: dir });
      await client.query('SELECT 1');
      expect(await client.query('SELECT 1')).toEqual([{ x: '1' }]);
      expect(f.calls).toHaveLength(1);
      expect(client.stats.cacheHits).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('builds the User-Agent from package.json', () => {
    expect(defaultUserAgent()).toMatch(/^CineMatch\/\d+\.\d+\.\d+ \(https:\/\/github\.com\/[^)]+\) node\//);
  });

  it('reads Retry-After as seconds or an HTTP date', () => {
    expect(retryAfterMs('5')).toBe(5000);
    expect(retryAfterMs('Thu, 01 Jan 2026 00:00:10 GMT', Date.parse('2026-01-01T00:00:00Z'))).toBe(10_000);
    expect(retryAfterMs(null)).toBeNull();
  });
});
