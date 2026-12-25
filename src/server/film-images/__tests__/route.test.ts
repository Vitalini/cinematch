import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as appRoute from '../../../app/api/v1/film-images/[filmId]/[kind]/[size]/route.ts';
import { TMDB_MAX_AGE_DAYS } from '../../../data/tmdb/client.ts';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixtureCatalog } from '../../../db/fixture-catalog.ts';
import { profile, tmdbDisplay } from '../../../db/schema.ts';
import { byTitle } from '../../../engine/__tests__/fixture-source.ts';
import { createPgSource } from '../../candidates.ts';
import { behindGate } from '../../gate.ts';
import { createRuntime, type Runtime } from '../../runtime.ts';
import { COOKIE_NAME, signProfileId } from '../../session.ts';
import { filmImageRoute, type FilmImageDeps } from '../route.ts';
import { createImageStore, DAY_MS, DOWNLOADS_PER_10_MIN, MIN_FREE_BYTES, type ImageStore } from '../store.ts';
import { fakeImage, imageAnswer, imageHost, type ImageHost } from './helpers.ts';

const BOTH = byTitle('Arrival');
const POSTER_ONLY = byTitle('Paddington 2');
const CHANGED = byTitle('Seven');
const OLD = byTitle('Dune');
const NO_ROW = byTitle('Coco');
const SECRET = 'x'.repeat(32);

let h: DbHandle;
let rt: Runtime;
let root: string;
let host: ImageHost;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: SECRET, loadEmbedder: () => Promise.reject(new Error('no model')) });
  const row = (filmId: string, posterPath: string | null, backdropPath: string | null, ageDays = 1) => ({ filmId, tmdbId: 1, posterPath, backdropPath, backdropAsked: true, fetchedAt: new Date(Date.now() - ageDays * DAY_MS) });
  await h.db.insert(tmdbDisplay).values([
    row(BOTH, '/poster.jpg', '/backdrop.jpg'),
    row(POSTER_ONLY, '/only.jpg', null),
    // As if somebody had changed the database by hand.
    row(CHANGED, '//other.host/x.jpg', '/../../x.jpg'),
    row(OLD, '/old.jpg', '/old.jpg', 181),
  ]);
}, 60_000);
afterAll(async () => {
  await h.close();
});
beforeEach(() => {
  vi.stubEnv('TMDB_API_TOKEN', 'test-token');
  root = mkdtempSync(join(tmpdir(), 'cm-image-route-'));
  host = imageHost();
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const routeWithHost = (deps: FilmImageDeps = {}) => {
  const store = createImageStore({ dir: join(root, 'tmdb-images'), fetch: host as typeof fetch, freeBytes: async () => 2 * MIN_FREE_BYTES, log: () => {} });
  return filmImageRoute({ on: () => true, runtime: async () => rt, db: async () => h.db, store: () => store, ...deps });
};
type Route = ReturnType<typeof routeWithHost>;
const get = (route: Route, filmId: string, kind = 'poster', size = 'w154', { query = '', headers = {} }: { query?: string; headers?: Record<string, string> } = {}) =>
  route(new Request(`http://localhost/api/v1/film-images/x${query}`, { headers }), { params: Promise.resolve({ filmId, kind, size }) });
const cookieOf = (id: string) => `${COOKIE_NAME}=${encodeURIComponent(signProfileId(id, SECRET))}`;
/** Everything a caller can see of an answer. */
const seen = async (res: Response) => ({ status: res.status, headers: [...res.headers].sort(), body: await res.text() });

describe('the film image route', () => {
  it('serves the image of a film and a slot, from the fixed host and then from the disk', async () => {
    const route = routeWithHost();
    for (let i = 0; i < 3; i++) {
      const res = await get(route, BOTH, 'backdrop', 'w1280', { query: '?v=anything' });
      expect(res.status).toBe(200);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(fakeImage());
      expect(Object.fromEntries(res.headers)).toEqual({
        'cache-control': 'private, max-age=86400',
        'content-length': '300',
        'content-security-policy': "default-src 'none'",
        'content-type': 'image/jpeg',
        'cross-origin-resource-policy': 'same-origin',
        'x-content-type-options': 'nosniff',
      });
    }
    expect(host.mock.calls.map(([url]) => url)).toEqual(['https://image.tmdb.org/t/p/w1280/backdrop.jpg']);
  });

  it.each<[string, string, string, string, string?]>([
    ['an unknown size', BOTH, 'poster', 'w500'],
    ['the original', BOTH, 'poster', 'original'],
    ['a size of the other kind', BOTH, 'poster', 'w1280'],
    ['a size with a path', BOTH, 'poster', 'w154/../../x'],
    ['an unknown kind', BOTH, 'logo', 'w154'],
    ['a kind of the object prototype', BOTH, '__proto__', 'w154'],
    ['a film id with a path', `${BOTH}/../x.jpg`, 'poster', 'w154'],
    ['a film id with an encoded slash', `${BOTH}%2F..%2Fx`, 'poster', 'w154'],
    ['two dots', '..', 'poster', 'w154'],
    ['an address as film id', 'https://other.host/x.jpg', 'poster', 'w154'],
    ['a film id with a line end', `${BOTH}\n`, 'poster', 'w154'],
    ['SQL in the film id', "Q1' or '1'='1", 'poster', 'w154'],
    ['an endless film id', `Q${'9'.repeat(5000)}`, 'poster', 'w154'],
    ['another host in v, for a film without an image', NO_ROW, 'poster', 'w154', '?v=https://other.host/x.jpg&url=https://other.host/x.jpg&path=/x.jpg'],
    ['a stored path to another host', CHANGED, 'poster', 'w154'],
    ['a stored path out of the folder', CHANGED, 'backdrop', 'w780'],
  ])('answers %s with 400 or 404 and no outside request', async (_name, filmId, kind, size, query) => {
    const res = await get(routeWithHost(), filmId, kind, size, { query });
    expect([400, 404]).toContain(res.status);
    expect(await res.text()).toBe('');
    expect(host).not.toHaveBeenCalled();
    expect(readdirSync(root)).toEqual([]);
  });

  it('takes nothing for the outside address from the request, also for a film with an image', async () => {
    await get(routeWithHost(), BOTH, 'poster', 'w154', { query: '?v=https://other.host/x.jpg&size=original', headers: { host: 'other.host', 'x-forwarded-host': 'other.host', cookie: 'a=b', referer: 'http://localhost/you' } });
    expect(host.mock.calls.map(([url]) => url)).toEqual(['https://image.tmdb.org/t/p/w154/poster.jpg']);
    const sent = new Headers(host.mock.calls[0]![1]!.headers);
    expect([sent.get('cookie'), sent.get('referer'), sent.get('authorization')]).toEqual([null, null, null]);
    expect(JSON.stringify(host.mock.calls[0]![1])).not.toContain('test-token');
  });

  it('answers the same for an unknown film, a film without a row, without that image, and with a row past six months', async () => {
    const route = routeWithHost();
    const answers = await Promise.all([get(route, 'Q123456789'), get(route, NO_ROW), get(route, POSTER_ONLY, 'backdrop', 'w780'), get(route, OLD)].map(async (r) => seen(await r)));
    expect(answers[0]!.status).toBe(404);
    for (const a of answers) expect(a).toEqual(answers[0]);
    expect(host).not.toHaveBeenCalled();
  });

  it.each(['cross-site', 'same-site'])('refuses a request from a page of another site (%s)', async (site) => {
    const res = await get(routeWithHost(), BOTH, 'poster', 'w154', { headers: { 'sec-fetch-site': site } });
    expect(res.status).toBe(403);
    expect(host).not.toHaveBeenCalled();
  });
  it.each(['same-origin', 'none'])('answers the app and a typed address (%s)', async (site) => {
    expect((await get(routeWithHost(), BOTH, 'poster', 'w154', { headers: { 'sec-fetch-site': site } })).status).toBe(200);
  });

  it('is off without a token or a word to turn it on, before the database is opened', async () => {
    const db = vi.fn(async () => h.db);
    const on = vi.fn(() => true);
    vi.stubEnv('TMDB_API_TOKEN', '');
    const answers = [await get(routeWithHost({ db, on }), BOTH)];
    vi.stubEnv('TMDB_API_TOKEN', 'test-token');
    answers.push(await get(routeWithHost({ db, on: undefined }), BOTH), await get(routeWithHost({ db, on: async () => false }), BOTH), await get(appRoute.GET, BOTH));
    expect(answers.map((r) => r.status)).toEqual([404, 404, 404, 404]);
    expect(answers.every((r) => r.headers.get('cache-control') === 'no-store')).toBe(true);
    expect(on).not.toHaveBeenCalled();
    expect(db).not.toHaveBeenCalled();
    expect(host).not.toHaveBeenCalled();
  });

  it('reads no profile, starts none and sets no cookie: a deleted profile, a forged and no cookie get the same answer', async () => {
    const adult = byTitle('Seven');
    await h.db.update(tmdbDisplay).set({ posterPath: '/adult.jpg' }).where(eq(tmdbDisplay.filmId, adult));
    const profiles = async () => (await h.db.execute(sql`select id, last_seen_at::text from profile order by id`)).rows;
    const before = await profiles();
    const route = routeWithHost();
    const answers = [];
    for (const cookie of [cookieOf(randomUUID()), `${COOKIE_NAME}=forged`, '', '', '']) answers.push(await seen(await get(route, adult, 'poster', 'w154', { headers: { cookie } })));
    for (const a of answers) {
      expect(a.status).toBe(200);
      // The seconds a browser may keep it are the only part that could move.
      expect(a).toEqual(answers[0]);
      expect(a.headers.map(([name]) => name)).not.toContain('set-cookie');
    }
    expect(await profiles()).toEqual(before);
    expect(host).toHaveBeenCalledTimes(1);
    await h.db.update(tmdbDisplay).set({ posterPath: '//other.host/x.jpg' }).where(eq(tmdbDisplay.filmId, adult));
  });

  describe('follows the age rule of the lookups', () => {
    const REFUSED = byTitle('Sicario');
    const ALLOWED = byTitle('Paddington 2');
    beforeAll(async () => {
      await h.db.insert(tmdbDisplay).values({ filmId: REFUSED, tmdbId: 1, posterPath: '/refused.jpg', backdropPath: null, backdropAsked: true, fetchedAt: new Date() });
    });
    afterAll(async () => {
      await h.db.delete(tmdbDisplay).where(eq(tmdbDisplay.filmId, REFUSED));
    });
    const cookieAt = async (age: number | null) => {
      const [row] = await h.db.insert(profile).values({ birthYear: age == null ? null : new Date().getUTCFullYear() - age - 1 }).returning({ id: profile.id });
      return cookieOf(row!.id);
    };

    it.each([10, 15])('at %s a refused film is an unknown one: nothing is asked for and no kept file is read', async (age) => {
      const image = vi.fn<ImageStore['image']>(async () => ({ bytes: fakeImage(), type: 'image/jpeg' }));
      const route = routeWithHost({ store: () => ({ image }) });
      const headers = { cookie: await cookieAt(age) };
      const refused = await seen(await get(route, REFUSED, 'poster', 'w154', { headers }));
      expect(refused.status).toBe(404);
      expect(refused).toEqual(await seen(await get(route, 'Q123456789', 'poster', 'w154', { headers })));
      expect(image).not.toHaveBeenCalled();
      expect((await get(route, ALLOWED, 'poster', 'w154', { headers })).status).toBe(200);
      expect(image).toHaveBeenCalledOnce();
    });

    it('refuses the file that an adult brought to the disk, and asks the host for nothing', async () => {
      const route = routeWithHost();
      expect((await get(route, REFUSED, 'poster', 'w154', { headers: { cookie: await cookieAt(30) } })).status).toBe(200);
      host.mockClear();
      expect((await get(route, REFUSED, 'poster', 'w154', { headers: { cookie: await cookieAt(15) } })).status).toBe(404);
      expect(host).not.toHaveBeenCalled();
    });

    it('gives every film to an adult, to a profile with no year and without a profile, for this browser alone', async () => {
      const route = routeWithHost();
      for (const cookie of [await cookieAt(30), await cookieAt(null), '']) {
        const res = await get(route, REFUSED, 'poster', 'w154', { headers: { cookie } });
        expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, max-age=86400']);
      }
    });

    it('answers no image when the rule cannot be read', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const admitted = vi.spyOn(rt, 'admitted').mockRejectedValue(new Error('connection lost'));
      const res = await get(routeWithHost(), ALLOWED, 'poster', 'w154', { headers: { cookie: await cookieAt(15) } });
      expect(await seen(res)).toMatchObject({ status: 500, body: '' });
      expect(host).not.toHaveBeenCalled();
      admitted.mockRestore();
      log.mockRestore();
    });
  });

  it('lets a browser keep the image no longer than the row may live', async () => {
    const [row] = await h.db.select().from(tmdbDisplay).where(eq(tmdbDisplay.filmId, BOTH));
    const end = row!.fetchedAt.getTime() + TMDB_MAX_AGE_DAYS * DAY_MS;
    const at = async (now: number) => (await get(routeWithHost({ now: () => now }), BOTH)).headers.get('cache-control');
    expect(await at(end - 3_600_000)).toBe('private, max-age=3600');
    expect(await at(end)).toBe('no-store');
  });

  it.each([
    ['a refused answer', () => imageAnswer(fakeImage(), 'text/html'), 404],
    ['a missing file', () => new Response('', { status: 404 }), 404],
    ['a host that is down', () => Promise.reject(new TypeError('fetch failed')), 503],
  ] as const)('%s is no image and no browser keeps it', async (_name, answer, status) => {
    host = imageHost(answer);
    const route = routeWithHost();
    for (let i = 0; i < 3; i++) expect(await seen(await get(route, BOTH))).toMatchObject({ status, body: '', headers: expect.arrayContaining([['cache-control', 'no-store']]) });
    expect(host).toHaveBeenCalledTimes(1);
  });

  it('answers 503 past the budget of downloads', async () => {
    const store = createImageStore({ dir: join(root, 'x'), fetch: host as typeof fetch, freeBytes: async () => 0, log: () => {} });
    const route = routeWithHost({ store: () => store });
    for (let i = 0; i < DOWNLOADS_PER_10_MIN; i++) expect((await get(route, BOTH)).status).toBe(200);
    expect((await get(route, BOTH)).status).toBe(503);
    expect(host).toHaveBeenCalledTimes(DOWNLOADS_PER_10_MIN);
  });

  it('answers 503 during a restore, and a slow image host does not hold a restore up', async () => {
    let answer!: (r: Response) => void;
    host = imageHost(() => new Promise((r) => (answer = r)));
    const route = routeWithHost();
    const slow = get(route, BOTH);
    while (!answer) await new Promise((r) => setImmediate(r));
    await behindGate(async () => expect((await get(route, BOTH)).status).toBe(503), 1_000);
    answer(imageAnswer());
    expect((await slow).status).toBe(200);
  });

  it('a failure inside is a plain 500', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await get(routeWithHost({ db: () => Promise.reject(new Error('secret detail')) }), BOTH);
    expect(await seen(res)).toMatchObject({ status: 500, body: '' });
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
