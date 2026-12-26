import { inArray, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as appRoute from '../../app/api/v1/films/[id]/watch/route.ts';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import type { WatchByRegion } from '../../data/tmdb/watch.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { loadFixtureReleases } from '../../db/load-fixture.ts';
import { film, profile, titleOverride, tmdbWatch } from '../../db/schema.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { overview } from '../admin/overview.ts';
import { handleBadges, handleFresh, handleHealth, handleLists, handleOnboardingGet, handleProfile, handleProfileFresh, handleProfilePatch, handleReactionPost, handleRecommend, handleSearch, handleStats, handleTitleSearch } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import { filmViews } from '../films.ts';
import { behindGate } from '../gate.ts';
import { requestDay } from '../request-day.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { COOKIE_NAME, signProfileId } from '../session.ts';
import { watchDays, watchOn, watchRoute, type WatchDeps } from '../watch.ts';
import { newProfile } from './profiles.ts';

const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => Object.assign(new Float32Array(EMBEDDING_DIM), { 0: 1 })) };
const SECRET = 'x'.repeat(32);
const NOW = Date.parse('2027-01-31T12:00:00Z');
const DAY_MS = 86_400_000;

const FULL = byTitle('Arrival');
const NO_SERVICE = byTitle('Paddington 2');
const AT_LIMIT = byTitle('Seven');
const TOO_OLD = byTitle('Dune');
const NEVER = byTitle('Coco');
const REFUSED = byTitle('Sicario');
const HIDDEN = byTitle('Memento');
const CHANGED_ID = byTitle('Prisoners');

/** The page of the film. It must not name the region: the link would tell it to TMDB. */
const LINK = 'https://www.themoviedb.org/movie/1';
/** Made-up services. */
const OFFERS: WatchByRegion = { CA: { stream: ['Service A'], rent: ['Shop B'], buy: ['Shop B', 'Shop C'] } };

let h: DbHandle;
let rt: Runtime;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  await loadFixtureReleases(h.db, requestDay());
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: SECRET, loadEmbedder: async () => stubEmbedder });
  await h.db.update(film).set({ tmdbId: 1 });
  await h.db.insert(titleOverride).values({ kind: 'film', titleId: HIDDEN, hidden: true });
}, 60_000);
afterAll(async () => {
  await h.close();
});
const row = (filmId: string, ageDays: number, regions = OFFERS, tmdbId = 1) => ({ filmId, tmdbId, regions, fetchedAt: new Date(NOW - ageDays * DAY_MS) });
beforeEach(async () => {
  vi.stubEnv('TMDB_API_TOKEN', 'test-token');
  vi.stubEnv('TMDB_DISPLAY', '');
  await h.db.delete(tmdbWatch);
  await h.db.insert(tmdbWatch).values([row(FULL, 28), row(NO_SERVICE, 1, {}), row(AT_LIMIT, 30), row(TOO_OLD, 31), row(REFUSED, 1), row(HIDDEN, 1), row(CHANGED_ID, 1, OFFERS, 2)]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const get = (id: string, query = '?region=CA', { headers = {}, ...deps }: WatchDeps & { headers?: Record<string, string> } = {}) =>
  watchRoute({ runtime: async () => rt, now: () => NOW, ...deps })(new Request(`http://localhost/api/v1/films/x/watch${query}`, { headers }), { params: Promise.resolve({ id }) });
/** Everything a caller can see of an answer. */
const seen = async (res: Response) => ({ status: res.status, headers: [...res.headers].sort(), body: await res.text() });
const watchOf = async (id: string, query?: string) => {
  const res = await get(id, query);
  expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'no-store']);
  return (await res.json()).watch;
};
const cookieAt = async (age: number | null) => {
  const [p] = await h.db.insert(profile).values({ birthYear: age == null ? null : new Date().getUTCFullYear() - age - 1 }).returning({ id: profile.id });
  return { cookie: `${COOKIE_NAME}=${encodeURIComponent(signProfileId(p!.id, SECRET))}` };
};

describe('GET /api/v1/films/{id}/watch', () => {
  it('names the services to stream, rent and buy in the region, with the link and the day', async () => {
    expect(await watchOf(FULL)).toEqual({ region: 'CA', checked: '2027-01-03', link: LINK, stream: ['Service A'], rent: ['Shop B'], buy: ['Shop B', 'Shop C'] });
  });

  it('answers three empty lists when no service is known: in this region, or in any', async () => {
    expect(await watchOf(FULL, '?region=FR')).toEqual({ region: 'FR', checked: '2027-01-03', link: LINK, stream: [], rent: [], buy: [] });
    expect(await watchOf(NO_SERVICE)).toEqual({ region: 'CA', checked: '2027-01-30', link: LINK, stream: [], rent: [], buy: [] });
  });

  it('shows data of 30 days, and answers null for 31 days, a film never asked for and a changed TMDB id', async () => {
    expect(await watchOf(AT_LIMIT)).toMatchObject({ checked: '2027-01-01' });
    for (const id of [TOO_OLD, NEVER, CHANGED_ID]) expect(await watchOf(id), id).toBeNull();
  });

  it.each(['', '?region=', '?region=ca', '?region=ZZ', '?region=CAN', '?region=__proto__', "?region=CA'--", '?country=CA'])('refuses the region of %j before the database is opened', async (query) => {
    const runtime = vi.fn(async () => rt);
    const res = await get(FULL, query, { runtime });
    expect([res.status, (await res.json()).error.code]).toEqual([400, 'invalid_request']);
    expect(runtime).not.toHaveBeenCalled();
  });

  it.each(['Q0', 'Q1/../Q2', "Q1' or '1'='1", `Q${'9'.repeat(16)}`])('refuses the film id %j', async (id) => {
    expect((await get(id)).status).toBe(400);
  });

  it.each(['cross-site', 'same-site'])('refuses a page of another site (%s)', async (site) => {
    expect((await get(FULL, undefined, { headers: { 'sec-fetch-site': site } })).status).toBe(403);
  });

  it('answers a film that the age rule refuses, and a hidden one, exactly like an unknown film', async () => {
    const headers = await cookieAt(10);
    const unknown = await seen(await get('Q123456789', undefined, { headers }));
    expect(unknown).toMatchObject({ status: 404, body: expect.stringContaining('unknown_film') });
    expect(await seen(await get(REFUSED, undefined, { headers }))).toEqual(unknown);
    expect(await seen(await get(HIDDEN))).toEqual(unknown);
    expect((await get(NO_SERVICE, undefined, { headers })).status).toBe(200);
    for (const other of [await cookieAt(30), await cookieAt(null), {}]) expect((await get(REFUSED, undefined, { headers: other })).status).toBe(200);
  });

  it('writes nothing, sets no cookie, asks no other server and logs nothing', async () => {
    const outside = vi.spyOn(globalThis, 'fetch');
    const logs = (['log', 'warn', 'error', 'info'] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    const headers = await cookieAt(30);
    const profiles = async () => (await h.db.execute(sql`select id, last_seen_at::text from profile order by id`)).rows;
    const before = await profiles();
    const answers = [await get(FULL), await get(FULL, undefined, { headers }), await get('Q123456789'), await get(FULL, '?region=ZZ')];
    for (const res of answers) expect(res.headers.get('set-cookie')).toBeNull();
    expect(await profiles()).toEqual(before);
    expect(outside).not.toHaveBeenCalled();
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it('answers no services when the age rule or the database fails, and its log names neither the film nor the region', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(rt, 'admitted').mockRejectedValue(new Error(`params: ${FULL},CA`));
    const res = await get(FULL, undefined, { headers: await cookieAt(15) });
    expect(await seen(res)).toMatchObject({ status: 500, body: expect.not.stringContaining('Service A') });
    const broken = await get(FULL, undefined, { runtime: async () => ({ ...rt, db: { select: () => { throw new Error(`params: ${FULL},CA`); } } as never }) });
    expect(broken.status).toBe(500);
    expect(log.mock.calls).toEqual([['[cinematch] watch 500 Error'], ['[cinematch] watch 500 Error']]);
  });

  it('answers 503 during a restore', async () => {
    await behindGate(async () => expect((await get(FULL)).status).toBe(503));
  });
});

describe('the mark on a film that the app shows', () => {
  const ALL = [FULL, NO_SERVICE, AT_LIMIT, TOO_OLD, NEVER, CHANGED_ID];
  const marked = async () => (await filmViews(h.db, ALL)).filter((f) => f.watch).map((f) => f.id);

  it('stands only on a film whose services can show now, also when no service is known', async () => {
    const at = vi.spyOn(Date, 'now').mockReturnValue(NOW);
    expect(await marked()).toEqual([FULL, NO_SERVICE, AT_LIMIT]);
    at.mockReturnValue(NOW + 2 * DAY_MS);
    expect(await marked()).toEqual([FULL, NO_SERVICE]);
  });

  it.each(['', 'off'])('is absent without a token or with the display off (%j)', async (display) => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    vi.stubEnv('TMDB_DISPLAY', display);
    if (!display) vi.stubEnv('TMDB_API_TOKEN', '');
    for (const view of await filmViews(h.db, ALL)) expect(view).not.toHaveProperty('watch');
  });

  it('leaves a marked film that the age rule refuses now, in the lists and in the rated films', async () => {
    const { cookie } = await cookieAt(30);
    const at = (method: string, path: string, body?: object) => new Request(`http://localhost/api/v1${path}`, { method, headers: { 'content-type': 'application/json', cookie }, ...(body && { body: JSON.stringify(body) }) });
    for (const id of [REFUSED, NO_SERVICE]) for (const kind of ['love', 'watchlist']) expect((await handleReactionPost(rt, at('POST', '/reactions', { filmId: id, kind }))).status).toBe(200);
    const offered = async () => {
      const lists = await (await handleLists(rt, at('GET', '/profile/lists'))).json();
      const { films } = await (await handleOnboardingGet(rt, at('GET', '/onboarding'))).json();
      return [...lists.watchlist, ...lists.history, ...films.map((f: { id: string }) => ({ film: f }))]
        .filter(({ film: f }) => [REFUSED, NO_SERVICE].includes(f.id))
        .map(({ film: f }) => `${f.title}: ${f.watch === true}`)
        .sort();
    };
    expect(await offered()).toEqual([...Array(3).fill('Paddington 2: true'), ...Array(3).fill('Sicario: true')]);
    await handleProfilePatch(rt, at('PATCH', '/profile', { birthYear: new Date().getUTCFullYear() - 11 }));
    expect(await offered()).toEqual([...Array(3).fill('Paddington 2: true'), ...Array(3).fill('Sicario: false')]);
  });
});

describe('without a token, or with the display switch off', () => {
  const OFF: Array<[name: string, token: string, display: string]> = [['no token', '', ''], ['TMDB_DISPLAY=off', 'test-token', 'off']];
  const off = (token: string, display: string) => {
    vi.stubEnv('TMDB_API_TOKEN', token);
    vi.stubEnv('TMDB_DISPLAY', display);
  };

  it.each(OFF)('%s: the route answers 404 with no body, and opens no database', async (_name, token, display) => {
    off(token, display);
    const runtime = vi.fn(async () => rt);
    expect(watchOn()).toBe(false);
    const answers = [await get(FULL, undefined, { runtime }), await get('Q123456789', '?region=ZZ', { runtime }), await appRoute.GET(new Request('http://localhost/api/v1/films/x/watch?region=CA'), { params: Promise.resolve({ id: FULL }) })];
    for (const res of answers) expect(await seen(res)).toEqual({ status: 404, headers: [['cache-control', 'no-store']], body: '' });
    expect(runtime).not.toHaveBeenCalled();
  });

  /** The answers of the app to one adult, byte for byte. Only the random id of a request is taken out. */
  async function appAnswers(cookie: string): Promise<string[]> {
    const send = (path: string, body?: object) =>
      new Request(`http://localhost/api/v1${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie }, ...(body && { body: JSON.stringify(body) }) });
    const answers = [
      await handleHealth(rt),
      await handleRecommend(rt, send('/recommend', { moodId: 'cozy', company: 'solo' })),
      await handleRecommend(rt, send('/recommend', { text: 'like Arrival', company: 'couple' })),
      await handleSearch(rt, send('/films/search?q=the')),
      await handleTitleSearch(rt, send('/search?q=villeneuve')),
      await handleOnboardingGet(rt, send('/onboarding')),
      await handleBadges(rt, send('/badges')),
      await handleLists(rt, send('/profile/lists')),
      await handleProfile(rt, send('/profile')),
      await handleStats(rt, send('/stats')),
      await handleFresh(rt, send('/fresh?window=now')),
      await handleProfileFresh(rt, send('/profile/fresh?window=soon')),
    ];
    const texts = await Promise.all(answers.map(async (res) => JSON.stringify(await seen(res))));
    return [...texts, JSON.stringify(await overview(rt))].map((text) => text.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, 'id'));
  }

  it.each(OFF)('%s: every answer of the app is byte-identical with and without stored services', async (_name, token, display) => {
    off(token, display);
    const cookie = await newProfile(rt);
    await handleReactionPost(rt, new Request('http://localhost/api/v1/reactions', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ filmId: FULL, kind: 'love' }) }));
    const stored = await appAnswers(cookie);
    expect(stored).toHaveLength(13);
    for (const text of stored) expect(text).not.toMatch(/Service A|Shop B|"watch"|"status":[45]/);
    await h.db.delete(tmdbWatch);
    expect(await appAnswers(cookie)).toEqual(stored);
  });
});

describe('the days for the admin', () => {
  it('gives the newest day of the data and the last day it shows, and nulls without data', async () => {
    expect(await watchDays(h.db)).toEqual({ lastFetched: '2027-01-30', showsUntil: '2027-03-01' });
    expect(await overview(rt)).toMatchObject({ watch: { lastFetched: '2027-01-30' } });
  });

  it('counts only data that may show now: not of a hidden film, of a changed TMDB id or past 30 days', async () => {
    expect(await watchDays(h.db, NOW)).toEqual({ lastFetched: '2027-01-30', showsUntil: '2027-03-01' });
    await h.db.delete(tmdbWatch).where(inArray(tmdbWatch.filmId, [NO_SERVICE, REFUSED]));
    expect(await watchDays(h.db, NOW)).toEqual({ lastFetched: '2027-01-03', showsUntil: '2027-02-02' });
    await h.db.delete(tmdbWatch).where(inArray(tmdbWatch.filmId, [FULL, AT_LIMIT]));
    expect(await h.db.$count(tmdbWatch)).toBe(3);
    expect(await watchDays(h.db, NOW)).toEqual({ lastFetched: null, showsUntil: null });
  });
});
