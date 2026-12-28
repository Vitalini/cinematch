import { afterEach, describe, expect, it, vi } from 'vitest';
import { accessOf, createLoginLimiter, isLocal, isLoopback, signAdminCookie, verifyAdminCookie } from '../access.ts';
import { accessConfig, adminRoute, json, setAccessConfig } from '../http.ts';
import { PEER_HEADER, peerStamp } from '../peer.ts';
import { handleLogin, handleStatus } from '../session.ts';

const TOKEN = 'a-long-admin-token-for-tests-0001';
const SECRET = 'test-secret-test-secret-test-secret';
const LOCAL = { token: null, local: true, secret: SECRET };
const local = (extra: Record<string, string> = {}) => new Headers({ [PEER_HEADER]: peerStamp('127.0.0.1'), host: 'localhost:4310', ...extra });

describe('the local check', () => {
  it('accepts loopback in IPv4, IPv6 and mapped form', () => {
    for (const peer of ['127.0.0.1', '127.8.9.10', '::1', '::ffff:127.0.0.1']) expect(isLocal(local({ [PEER_HEADER]: peerStamp(peer) })), peer).toBe(true);
    for (const host of ['127.0.0.1:4310', '[::1]:4310', 'localhost']) expect(isLocal(local({ host })), host).toBe(true);
    expect(isLoopback('128.0.0.1')).toBe(false);
    expect(isLoopback('::ffff:10.0.0.1')).toBe(false);
  });

  it('refuses a LAN peer with Host: localhost, a forged X-Forwarded-For, Forwarded, a rebinding host and a missing tag', () => {
    expect(isLocal(local({ [PEER_HEADER]: peerStamp('192.168.1.20') }))).toBe(false);
    expect(isLocal(local({ 'x-forwarded-for': '127.0.0.1, 203.0.113.9' }))).toBe(false);
    expect(isLocal(local({ 'x-forwarded-for': '127.0.0.1' }))).toBe(true);
    expect(isLocal(local({ forwarded: 'for=127.0.0.1' }))).toBe(false);
    expect(isLocal(local({ host: 'evil.example:4310' }))).toBe(false);
    expect(isLocal(new Headers({ host: 'localhost:4310' }))).toBe(false);
  });
});

describe('modes and the admin cookie', () => {
  const cfg = { token: TOKEN, local: false, secret: SECRET };
  it('is local with no token, off for a remote request or without local mode, and token mode everywhere once a token is set', () => {
    expect(accessOf(local(), undefined, LOCAL)).toEqual({ mode: 'local', allowed: true });
    expect(accessOf(local({ [PEER_HEADER]: peerStamp('10.0.0.5') }), undefined, LOCAL)).toEqual({ mode: 'off', allowed: false });
    expect(accessOf(local(), undefined, { ...LOCAL, local: false })).toEqual({ mode: 'off', allowed: false });
    expect(accessOf(local(), undefined, cfg)).toEqual({ mode: 'token', allowed: false });
    expect(accessOf(local(), signAdminCookie(TOKEN, SECRET), cfg)).toEqual({ mode: 'token', allowed: true });
  });

  it('refuses an expired, a tampered and an old-token cookie', () => {
    const now = Date.now();
    const cookie = signAdminCookie(TOKEN, SECRET, now);
    expect(verifyAdminCookie(cookie, TOKEN, SECRET, now + 31 * 24 * 3600 * 1000)).toBe(false);
    expect(verifyAdminCookie(cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), TOKEN, SECRET, now)).toBe(false);
    expect(verifyAdminCookie(`${Number(cookie.split('.')[0]) + 1}.${cookie.split('.')[1]}`, TOKEN, SECRET, now)).toBe(false);
    expect(verifyAdminCookie(cookie, `${TOKEN}-changed`, SECRET, now)).toBe(false);
    expect(verifyAdminCookie(cookie, TOKEN, `${SECRET}-changed`, now)).toBe(false);
  });

  it('counts failed logins per peer', () => {
    const limiter = createLoginLimiter(5, 60_000);
    for (let i = 0; i < 5; i++) limiter.fail('a', 1000 + i);
    expect(limiter.blocked('a', 2000)).toBe(true);
    expect(limiter.blocked('b', 2000)).toBe(false);
    expect(limiter.blocked('a', 70_000)).toBe(false);
  });
});

const req = (method: string, headers: Record<string, string>, body?: unknown) =>
  new Request('http://localhost:4310/api/admin/x', { method, headers: { [PEER_HEADER]: peerStamp('127.0.0.1'), host: 'localhost:4310', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
const handler = adminRoute(async () => json({ ok: true }));
const call = (r: Request) => handler(r, { params: Promise.resolve({}) });

describe('adminRoute', () => {
  it('answers 404 for every method when the admin is off', async () => {
    setAccessConfig(LOCAL);
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) expect((await call(req(method, { [PEER_HEADER]: peerStamp('10.0.0.5') }))).status, method).toBe(404);
  });

  it('answers 404 to a request without a peer stamp, whatever its other headers say', async () => {
    setAccessConfig(LOCAL);
    const untagged = req('GET', { 'x-forwarded-for': '127.0.0.1', origin: 'http://localhost:4310', 'sec-fetch-site': 'same-origin' });
    untagged.headers.delete(PEER_HEADER);
    expect((await call(untagged)).status).toBe(404);
  });

  it('refuses a mutation with a foreign or missing Origin, or a body that is not JSON', async () => {
    setAccessConfig(LOCAL);
    const json = { 'content-type': 'application/json' };
    expect((await call(req('POST', { ...json, origin: 'https://evil.example' }, {}))).status).toBe(403);
    expect((await call(req('POST', json, {}))).status).toBe(403);
    expect((await call(req('POST', { origin: 'http://localhost:4310', 'content-type': 'text/plain' }, {}))).status).toBe(415);
  });

  it('refuses a request another site started, GET included, and serves the rest', async () => {
    setAccessConfig(LOCAL);
    const sameOrigin = { origin: 'http://localhost:4310', 'content-type': 'application/json' };
    for (const r of [req('GET', { 'sec-fetch-site': 'cross-site' }), req('POST', { ...sameOrigin, 'sec-fetch-site': 'cross-site' }, {})]) {
      const res = await call(r);
      expect(res.status, r.method).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: 'cross_origin' } });
    }
    for (const site of ['same-origin', 'same-site', 'none']) expect((await call(req('GET', { 'sec-fetch-site': site }))).status, site).toBe(200);
    expect((await call(req('GET', {}))).status).toBe(200);
  });

  it('answers 401 in token mode without the cookie, also for a local request', async () => {
    setAccessConfig({ token: TOKEN, local: false, secret: SECRET });
    expect((await call(req('GET', {}))).status).toBe(401);
  });
});

describe('login and status', () => {
  const login = (token: string, peer = '127.0.0.1') =>
    handleLogin(req('POST', { origin: 'http://localhost:4310', 'content-type': 'application/json', [PEER_HEADER]: peerStamp(peer) }, { token }));

  it('sets the admin cookie for the right token and answers 429 on the sixth failure in a minute', async () => {
    setAccessConfig({ token: TOKEN, local: false, secret: SECRET });
    const ok = await login(TOKEN);
    expect(ok.status).toBe(200);
    const cookie = ok.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^cm_admin=\d+\.[\w-]+; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Strict$/);
    expect(cookie).not.toContain(TOKEN);
    const status = await (await handleStatus(req('GET', { cookie: cookie.split(';')[0]! }))).json();
    expect(status).toEqual({ available: true, mode: 'token' });
    for (let i = 0; i < 5; i++) expect((await login('wrong', '10.1.1.1')).status).toBe(401);
    expect((await login(TOKEN, '10.1.1.1')).status).toBe(429);
  });

  it('says nothing about the mode when the admin is not available', async () => {
    setAccessConfig({ token: TOKEN, local: false, secret: SECRET });
    expect(await (await handleStatus(req('GET', {}))).json()).toEqual({ available: false });
    setAccessConfig(LOCAL);
    expect(await (await handleStatus(req('GET', { [PEER_HEADER]: peerStamp('10.0.0.5') }))).json()).toEqual({ available: false });
    expect((await login(TOKEN)).status).toBe(404);
  });

  it('refuses a status request another site started', async () => {
    setAccessConfig(LOCAL);
    expect((await handleStatus(req('GET', { 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
  });
});

describe('the access configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    setAccessConfig(null);
  });

  it('keeps the admin off for a local request when ADMIN_TOKEN is too short, with one warning', () => {
    vi.stubEnv('ADMIN_TOKEN', 'short');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setAccessConfig(null);
    expect(accessOf(local(), undefined, accessConfig())).toEqual({ mode: 'off', allowed: false });
    accessConfig();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
