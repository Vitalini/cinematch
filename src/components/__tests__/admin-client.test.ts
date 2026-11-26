import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { AdminApiError, createAdminClient, errorMessage, query } from '../admin/admin-client.ts';

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (status: number, code: string, message = 'server text') => reply(status, { error: { code, message } });

describe('admin client', () => {
  it('sends JSON with an empty object on every mutation and none on a read', async () => {
    const calls: Array<[string, RequestInit]> = [];
    const client = createAdminClient({ fetch: (async (url: string, init: RequestInit) => (calls.push([url, init]), reply(200, { ok: true }))) as typeof fetch });
    await client.get('/overview');
    await client.del('/titles/film/Q1');
    await client.patch('/titles/film/Q1', { hidden: true });
    expect(calls.map(([u, i]) => [u, i.method, i.body, (i.headers as Record<string, string>)['content-type']])).toEqual([
      ['/api/admin/overview', 'GET', undefined, undefined],
      ['/api/admin/titles/film/Q1', 'DELETE', '{}', 'application/json'],
      ['/api/admin/titles/film/Q1', 'PATCH', '{"hidden":true}', 'application/json'],
    ]);
    expect(calls.every(([, i]) => i.credentials === 'same-origin')).toBe(true);
  });

  it('maps error codes to dictionary messages', async () => {
    const client = createAdminClient({ fetch: (async () => fail(409, 'golden_title')) as typeof fetch });
    const err = await client.del('/titles/film/Q1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AdminApiError);
    expect(err).toMatchObject({ status: 409, code: 'golden_title' });
    expect(errorMessage(err)).toBe(t.admin.errors.golden_title);
    expect(errorMessage(new AdminApiError(400, 'some_new_code', 'From the server.'))).toBe('From the server.');
    expect(errorMessage(new Error('boom'))).toBe(t.admin.errors.server_error);
    const plain404 = createAdminClient({ fetch: (async () => new Response('Not Found', { status: 404 })) as typeof fetch });
    expect(await plain404.get('/overview').catch(errorMessage)).toBe(t.admin.errors.not_found);
    const offline = createAdminClient({ fetch: (async () => Promise.reject(new TypeError('failed'))) as typeof fetch });
    expect(await offline.get('/overview').catch(errorMessage)).toBe(t.admin.errors.network);
  });

  it('retries 503 maintenance with back-off, then reports it', async () => {
    const waits: number[] = [];
    let n = 0;
    const flaky = createAdminClient({
      fetch: (async () => (++n < 3 ? fail(503, 'maintenance') : reply(200, { done: true }))) as typeof fetch,
      sleep: async (ms) => void waits.push(ms),
    });
    expect(await flaky.get('/overview')).toEqual({ done: true });
    expect(waits).toEqual([1000, 2000]);

    waits.length = 0;
    const down = createAdminClient({ fetch: (async () => fail(503, 'maintenance')) as typeof fetch, sleep: async (ms) => void waits.push(ms) });
    expect(await down.get('/overview').catch(errorMessage)).toBe(t.admin.errors.maintenance);
    expect(waits).toEqual([1000, 2000, 4000, 8000]);
  });

  it('builds a query string from the set values only', () => {
    expect(query({ q: 'die hard', page: 2, kind: undefined, hidden: false, edited: true, sort: '' })).toBe('?q=die+hard&page=2&edited=true');
    expect(query({})).toBe('');
  });
});
