import { globSync, readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { loadEnv } from '../../../config/env.ts';
import { fromRoot } from '../../../paths.ts';
import { peerStamp } from '../../admin/peer.ts';
import { getRuntime, type Runtime } from '../../runtime.ts';
import { json } from '../respond.ts';
import { publicRoute } from '../route.ts';
import { post, resetGuards } from './helpers.ts';

vi.mock('../../runtime.ts', async (original) => ({ ...(await original<typeof import('../../runtime.ts')>()), getRuntime: vi.fn() }));

const work = vi.fn(async () => json({ ok: true }));
const { POST, OPTIONS } = publicRoute('POST', { name: 'stub', slot: 'lookup', request: z.object({}).loose(), answer: work });
const LAN = '192.168.1.20';
const from = (address: string, headers: Record<string, string> = {}) => ({ 'x-cinematch-peer': peerStamp(address), ...headers });
const call = (headers: Record<string, string> = {}, body: unknown = {}) => POST(post(body, headers));

/** The settings of the server from the next call on. */
function configure(env: Record<string, string>) {
  for (const name of ['PUBLIC_API', 'PUBLIC_API_TRUST_PROXY', 'PUBLIC_API_RATE_PER_MIN', 'PUBLIC_API_TOTAL_PER_MIN']) vi.stubEnv(name, env[name] ?? '');
  resetGuards();
}
const OPEN = { PUBLIC_API: 'open', PUBLIC_API_TRUST_PROXY: '0' };
const PROXIED = { PUBLIC_API: 'open', PUBLIC_API_TRUST_PROXY: '1' };

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect((await res.json()).error.code).toBe(code);
}

beforeEach(() => {
  vi.mocked(getRuntime).mockResolvedValue({ catalogVersion: 'v', sourceInMemory: true, source: {} } as Runtime);
  work.mockClear();
  configure({});
});
afterEach(() => void vi.useRealTimers());
afterAll(() => {
  vi.unstubAllEnvs();
  resetGuards();
});

describe('the settings', () => {
  it('stop the server when open does not say whether a proxy stands in front, and for an unknown value', () => {
    expect(() => loadEnv({ PUBLIC_API: 'open' })).toThrow(/PUBLIC_API_TRUST_PROXY: 1 .* 0 /);
    for (const bad of [{ PUBLIC_API: 'on' }, { ...OPEN, PUBLIC_API_TRUST_PROXY: 'yes' }, { PUBLIC_API_RATE_PER_MIN: '0' }, { PUBLIC_API_RATE_PER_MIN: '10001' }, { PUBLIC_API_TOTAL_PER_MIN: '100001' }]) {
      expect(() => loadEnv(bad), JSON.stringify(bad)).toThrow();
    }
    expect(loadEnv(PROXIED)).toEqual({ PUBLIC_API: 'open', PUBLIC_API_TRUST_PROXY: true });
    expect(loadEnv({ PUBLIC_API: 'local' })).toEqual({ PUBLIC_API: 'local' });
  });
});

describe('who gets an answer', () => {
  it('off: nobody, also not for a preflight', async () => {
    configure({ PUBLIC_API: 'off' });
    await expectError(await call(), 403, 'forbidden');
    expect((await OPTIONS(post({}))).status).toBe(403);
    expect(work).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>]>([
    ['a neighbour on the network', from(LAN)],
    ['a neighbour, mapped into IPv6', from(`::ffff:${LAN}`)],
    ['no stamp', { 'x-cinematch-peer': '' }],
    ['no stamp, with headers that name this machine', { 'x-cinematch-peer': '', 'x-forwarded-for': '127.0.0.1', origin: 'http://localhost', 'sec-fetch-site': 'same-origin' }],
    ['a forged stamp', { 'x-cinematch-peer': '127.0.0.1 forged' }],
    ['a foreign Host', { host: 'example.org' }],
    ['a foreign forwarded address', { 'x-forwarded-for': LAN }],
    ['a foreign Origin', { origin: 'https://example.org' }],
    ['an Origin that only starts like this machine', { origin: 'http://localhost.example.org' }],
    ['an opaque Origin', { origin: 'null' }],
    ['a cross-site page', { 'sec-fetch-site': 'cross-site' }],
  ])('local, the default, refuses %s', async (_, headers) => {
    const res = await call(headers);
    expect([...res.headers.keys()].filter((h) => h.startsWith('access-control'))).toEqual([]);
    await expectError(res, 403, 'forbidden');
    expect((await OPTIONS(post({}, headers))).status).toBe(403);
    expect(work).not.toHaveBeenCalled();
  });

  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('local answers this machine as %s', async (address) => {
    const res = await call(from(address));
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('local answers a page of this machine and echoes its origin, on an error too', async () => {
    configure({ PUBLIC_API_RATE_PER_MIN: '1' });
    const origin = 'http://localhost:3000';
    const answers = [await call({ origin }), await call({ origin })];
    expect(answers.map((r) => r.status)).toEqual([200, 429]);
    for (const { headers } of answers) {
      expect(headers.get('access-control-allow-origin')).toBe(origin);
      expect(headers.get('vary')).toBe('Origin');
      expect(headers.get('access-control-expose-headers')).toBe('Retry-After');
      expect(headers.get('access-control-allow-credentials')).toBeNull();
    }
  });

  it('open answers a neighbour and any origin, and never without a stamp', async () => {
    configure(OPEN);
    const res = await call(from(LAN, { origin: 'https://example.org', 'sec-fetch-site': 'cross-site', host: 'films.example.org' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    await expectError(await call({ 'x-cinematch-peer': '' }), 403, 'forbidden');
  });

  it('names the methods and headers in a preflight, which counts for nothing', async () => {
    configure({ ...OPEN, PUBLIC_API_RATE_PER_MIN: '1' });
    for (let i = 0; i < 3; i++) {
      const res = await OPTIONS(post({}, from(LAN)));
      expect(res.status).toBe(204);
      expect(Object.fromEntries(res.headers)).toMatchObject({ 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'Content-Type' });
    }
    expect((await call(from(LAN))).status).toBe(200);
  });
});

describe('the limit of a caller', () => {
  it('is 60 calls a minute with the default settings, and the 61st answers 429 with Retry-After', async () => {
    for (let i = 0; i < 60; i++) expect((await call()).status).toBe(200);
    const res = await call();
    const wait = Number(res.headers.get('retry-after'));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(60);
    await expectError(res, 429, 'rate_limited');
    expect(work).toHaveBeenCalledTimes(60);
  });

  it('counts a call with a refused body', async () => {
    configure({ PUBLIC_API_RATE_PER_MIN: '1' });
    await expectError(await call({}, '{'), 400, 'invalid_json');
    await expectError(await call(), 429, 'rate_limited');
  });

  it('is 600 calls a minute for all callers, then 503 with Retry-After', async () => {
    configure(OPEN);
    for (let i = 0; i < 600; i++) expect((await call(from(`10.0.${i >> 8}.${i & 255}`))).status).toBe(200);
    const res = await call(from('10.1.0.1'));
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    await expectError(res, 503, 'busy');
  });

  /** True when the second call finds the only place of the first one's address taken. */
  const share = async (first: Record<string, string>, second: Record<string, string>) => {
    resetGuards();
    expect((await call(first)).status).toBe(200);
    return (await call(second)).status === 429;
  };

  it('goes by the socket address, whatever the headers say', async () => {
    configure({ ...OPEN, PUBLIC_API_RATE_PER_MIN: '1' });
    expect(await share(from(LAN), from(LAN, { 'x-forwarded-for': '203.0.113.9' }))).toBe(true);
    expect(await share(from('192.0.2.1'), from('::ffff:192.0.2.1'))).toBe(true);
    expect(await share(from('192.0.2.1'), from('::ffff:192.0.2.2'))).toBe(false);
    expect(await share(from('2001:db8::1'), from('2001:db8::2'))).toBe(true);
  });

  it('goes by the last forwarded entry behind the proxy of the operator', async () => {
    configure({ ...PROXIED, PUBLIC_API_RATE_PER_MIN: '1' });
    const via = (xff?: string) => from('127.0.0.1', xff == null ? {} : { 'x-forwarded-for': xff });
    expect(await share(via('203.0.113.1, 198.51.100.7'), via('203.0.113.2, 198.51.100.7'))).toBe(true);
    expect(await share(via('203.0.113.1, 198.51.100.7'), via('203.0.113.1, 198.51.100.8'))).toBe(false);
    // The MCP server on this machine sends no entry: it is served, as the loopback address.
    expect(await share(via(), via('not an address'))).toBe(true);
    expect(await share(via(), via('127.0.0.1'))).toBe(true);
    await expectError(await call(from(LAN, { 'x-forwarded-for': '198.51.100.7' })), 403, 'forbidden');
  });
});

describe('the body', () => {
  const sized = (bytes: number) => JSON.stringify({ pad: 'x'.repeat(bytes - '{"pad":""}'.length) });
  /** A body that arrives in parts, as from a socket. */
  const streamed = (parts: string[], { close = true, headers = {} }: { close?: boolean; headers?: Record<string, string> } = {}) => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const part of parts) c.enqueue(new TextEncoder().encode(part));
        if (close) c.close();
      },
    });
    const { headers: base } = post({}, headers);
    return new Request('http://localhost/api/public/v1/stub', { method: 'POST', headers: base, body, duplex: 'half' } as RequestInit);
  };
  const LIMIT = 16 * 1024;

  it('may hold 16 KB and not one byte more, whatever Content-Length says', async () => {
    expect((await POST(streamed([sized(LIMIT)]))).status).toBe(200);
    work.mockClear();
    const parts = [sized(LIMIT + 1).slice(0, 9000), sized(LIMIT + 1).slice(9000)];
    for (const headers of [[LIMIT + 1], [10], []].map(([length]): Record<string, string> => (length ? { 'content-length': String(length) } : {}))) {
      const res = await POST(streamed(parts, { headers }));
      expect(res.headers.get('connection')).toBe('close');
      await expectError(res, 413, 'body_too_large');
    }
    expect(work).not.toHaveBeenCalled();
  });

  it('must be JSON by its type', async () => {
    await expectError(await call({ 'content-type': 'text/plain' }), 415, 'unsupported_media_type');
    expect(work).not.toHaveBeenCalled();
    expect((await call({ 'content-type': 'application/json; charset=utf-8' })).status).toBe(200);
  });

  it('must arrive within 5 seconds', async () => {
    vi.useFakeTimers();
    const answer = vi.fn();
    const res = POST(streamed(['{"pad":'], { close: false })).then((r) => (answer(), r));
    await vi.advanceTimersByTimeAsync(4_900);
    expect(answer).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await expectError(await res, 408, 'request_timeout');
    expect(work).not.toHaveBeenCalled();
  });
});

it('stands in front of every public route file, and opens nothing of the app API', () => {
  const files = globSync('src/app/api/public/**/*.{ts,tsx,js,jsx}', { cwd: fromRoot() });
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const code = readFileSync(fromRoot(file), 'utf8');
    const exported = [...code.matchAll(/^export .*$/gm)].map(([line]) => line).filter((line) => !/^export const (runtime|dynamic) = '/.test(line));
    expect(exported, file).toEqual([expect.stringMatching(/^export const \{ (GET|POST), OPTIONS \} = publicRoute\('\1', \w+\);$/)]);
  }
  const app = globSync('src/{app/api/v1,server}/**/*.ts', { cwd: fromRoot() }).filter((file) => !file.startsWith('src/server/public/'));
  expect(app.length).toBeGreaterThan(50);
  expect(app.filter((file) => /access-control-/i.test(readFileSync(fromRoot(file), 'utf8')))).toEqual([]);
});
