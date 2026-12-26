import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type Db, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { loadFixtureReleases, readFixtureSeries } from '../../db/load-fixture.ts';
import { film, profile, profileTaste, reaction, tmdbDisplay, tmdbWatch, tvSeriesWatch } from '../../db/schema.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { EMPTY_ABOUT } from '../about-answers.ts';
import * as api from '../api.ts';
import { deleteProfile } from '../admin/profiles.ts';
import { createPgSource } from '../candidates.ts';
import { requestDay } from '../request-day.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { COOKIE_NAME, signProfileId } from '../session.ts';
import { newProfile, profileIdOf } from './profiles.ts';

const SECRET = 'test-secret-test-secret-test-secret';
const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM).fill(1 / Math.sqrt(EMBEDDING_DIM))) };
const ARRIVAL = byTitle('Arrival');
const SERIES = readFixtureSeries().find((s) => s.title === 'Breaking Bad')!.id;
let h: DbHandle;
let rt: Runtime;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  await loadFixtureReleases(h.db, requestDay());
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: SECRET, loadEmbedder: async () => stubEmbedder });
}, 60_000);
afterAll(async () => {
  await h.close();
});

type Handler = (rt: Runtime, req: Request) => Promise<Response>;
type Call = [name: string, handler: Handler, method: string, path: string, body?: object];
const request = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost/api/v1${url}`, { method, headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }) });
const send = ([, handler, method, url, body]: Call, cookie = '') => handler(rt, request(method, url, body, { cookie }));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (res: Response): Promise<any> => res.json();
const cookieFor = (id: string, secret = SECRET) => `${COOKIE_NAME}=${encodeURIComponent(signProfileId(id, secret))}`;

/** The number of rows of every table. */
async function rows(): Promise<Record<string, number>> {
  const tables = (await h.db.execute<{ name: string }>(sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows;
  const out: Record<string, number> = {};
  for (const { name } of tables) out[name] = (await h.db.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(name)}`)).rows[0]!.n;
  return out;
}
const stored = async (id: string) => (await h.db.select().from(profile).where(eq(profile.id, id))).length === 1;

/** Runs `before` between the check of the cookie and the next transaction, where another request can come in. */
function beforeTransaction(before: () => Promise<unknown>) {
  const real = h.db.transaction.bind(h.db);
  return vi.spyOn(h.db, 'transaction').mockImplementationOnce((async (run: Parameters<typeof real>[0]) => {
    await before();
    return real(run);
  }) as never);
}
const dropProfile = (cookie: string) => h.db.delete(profile).where(eq(profile.id, profileIdOf(cookie)));

const deletedCookie = async () => {
  const cookie = await newProfile(rt);
  await dropProfile(cookie);
  return cookie;
};

const PICKS: Call[] = [
  ['a mood', api.handleRecommend, 'POST', '/recommend', { moodId: 'tense' }],
  ['a text', api.handleRecommend, 'POST', '/recommend', { text: 'a quiet story about language and memory' }],
  ['a film', api.handleRecommend, 'POST', '/recommend', { seed: { filmId: ARRIVAL } }],
];
const READS: Call[] = [
  ['the title search', api.handleTitleSearch, 'GET', '/search?q=arrival'],
  ['the film search', api.handleSearch, 'GET', '/films/search?q=arrival'],
  ['onboarding', api.handleOnboardingGet, 'GET', '/onboarding'],
  ['a theme pack', api.handleOnboardingGet, 'GET', '/onboarding?pack=drama'],
  ['the badges', api.handleBadges, 'GET', '/badges'],
  ['the lists', api.handleLists, 'GET', '/profile/lists'],
  ['the stats', api.handleStats, 'GET', '/stats'],
  ['the profile', api.handleProfile, 'GET', '/profile'],
  ['the release list', api.handleProfileFresh, 'GET', '/profile/fresh?window=now&order=taste'],
];
const WRITES: Call[] = [
  ['the profile fields', api.handleProfilePatch, 'PATCH', '/profile', { birthYear: 1990 }],
  ['a mark', api.handleReactionPost, 'POST', '/reactions', { filmId: ARRIVAL, kind: 'love' }],
  ['the onboarding marks', api.handleOnboardingPost, 'POST', '/onboarding', { marks: [{ filmId: ARRIVAL, kind: 'love' }] }],
  ['a series mark', api.handleSeriesWatchPut, 'PUT', '/series/watch', { seriesId: SERIES, seasonsSeen: 'full' }],
];
const EMPTY = { marked: 0, tasteFilms: 0, liked: 0 };
const REMOVALS: Array<[Call, object]> = [
  [['a mark', api.handleReactionDelete, 'DELETE', '/reactions', { filmId: ARRIVAL, list: 'history' }], EMPTY],
  [['cleared onboarding marks', api.handleOnboardingPost, 'POST', '/onboarding', { marks: [], cleared: [ARRIVAL] }], EMPTY],
  [['a series mark', api.handleSeriesWatchDelete, 'DELETE', '/series/watch', { seriesId: SERIES }], { removed: false }],
  [['the year and the answers', api.handleProfilePatch, 'PATCH', '/profile', { birthYear: null, about: EMPTY_ABOUT }], EMPTY],
  [['the profile', api.handleProfileDelete, 'DELETE', '/profile'], { reset: false }],
];

const WITHOUT_PROFILE: Array<[name: string, cookie: () => Promise<string>, valid: boolean]> = [
  ['no cookie', async () => '', false],
  ['a cookie of another secret', async () => cookieFor(profileIdOf(await newProfile(rt)), 'another-secret-another-secret-0000'), false],
  ['the cookie of a deleted profile', deletedCookie, true],
];

describe.each(WITHOUT_PROFILE)('a request with %s', (_, makeCookie, valid) => {
  let cookie: string;
  let before: Record<string, number>;
  beforeAll(async () => {
    cookie = await makeCookie();
    before = await rows();
  });

  it('reads what a new visitor sees, and starts no profile', async () => {
    const visitor = await newProfile(rt);
    const started = await rows();
    for (const call of READS) {
      const res = await send(call, cookie);
      expect(res.status, call[0]).toBe(200);
      expect(res.headers.get('set-cookie'), call[0]).toBeNull();
      expect(await read(res), call[0]).toEqual(await read(await send(call, visitor)));
    }
    expect((await read(await send(READS[0]!, cookie))).results[0].film.title).toBe('Arrival');
    expect((await read(await send(READS.at(-1)!, cookie))).items.length).toBeGreaterThan(0);
    expect(await rows()).toEqual(started);
    await dropProfile(visitor);
  });

  it.each(PICKS)('picks for %s as for a new profile, and stores nothing', async (...call) => {
    const res = await send(call, cookie);
    const picks = await read(res);
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(picks.requestId).toBeNull();
    expect(await rows()).toEqual(before);
    const visitor = await newProfile(rt);
    const own = await read(await send(call, visitor));
    expect(own.requestId).toEqual(expect.any(String));
    expect(picks.items).toHaveLength(5);
    expect(picks.items).toEqual(own.items);
    const changed = await send(['changed', api.handleChanged, 'POST', '/recommend/changed', { requestId: own.requestId, ratingsBefore: [{ filmId: ARRIVAL, kind: null, rating: null }] }], cookie);
    expect(changed.status).toBe(404);
    await send(REMOVALS.at(-1)![0], visitor);
  });

  it.each(WRITES)('is refused a write of %s, with no row', async (...call) => {
    const res = await send(call, cookie);
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'no_profile', cookie: valid });
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await rows()).toEqual(before);
  });

  it('answers a removal with "nothing removed"', async () => {
    for (const [call, answer] of REMOVALS) {
      const res = await send(call, cookie);
      expect(res.status, call[0]).toBe(200);
      expect(await read(res), call[0]).toMatchObject(answer);
      expect(res.headers.get('set-cookie'), call[0]).toBeNull();
    }
    expect(await rows()).toEqual(before);
  });
});

describe('writes', () => {
  it('add no row when eight come at once without a cookie', async () => {
    const before = await rows();
    const answers = await Promise.all(Array.from({ length: 8 }, (_, i) => send(WRITES[i % WRITES.length]!)));
    expect(answers.map((r) => r.status)).toEqual(Array(8).fill(409));
    expect(await rows()).toEqual(before);
  });

  it('check the body and the title before the profile', async () => {
    for (const body of [{ filmId: 'Q1', kind: 'love' }, { filmId: ARRIVAL, kind: 'adore' }]) {
      expect((await send(['', api.handleReactionPost, 'POST', '/reactions', body])).status).toBe(400);
    }
  });

  it.each(WRITES)('of %s are refused when a delete comes first', async (...call) => {
    const cookie = await newProfile(rt);
    const spy = beforeTransaction(() => dropProfile(cookie));
    const res = await send(call, cookie);
    spy.mockRestore();
    expect(res.status).toBe(409);
    expect((await read(res)).error.cookie).toBe(true);
    expect(await stored(profileIdOf(cookie))).toBe(false);
    for (const table of [reaction, profileTaste, tvSeriesWatch]) expect(await h.db.select().from(table)).toEqual([]);
  });

  it('leave no log line without an owner when a delete comes before the log', async () => {
    const cookie = await newProfile(rt);
    const logged = (await rows()).recommendation_log;
    const spy = beforeTransaction(() => dropProfile(cookie));
    const res = await send(PICKS[0]!, cookie);
    spy.mockRestore();
    expect(res.status).toBe(200);
    expect((await read(res)).requestId).toBeNull();
    expect((await rows()).recommendation_log).toBe(logged);
  });

  it('leave no half of a mark after a late database error', async () => {
    const cookie = await newProfile(rt);
    await send(WRITES[1]!, cookie);
    const marks = () => h.db.select().from(reaction).where(eq(reaction.profileId, profileIdOf(cookie)));
    const before = await marks();
    const real = h.db.transaction.bind(h.db);
    const spy = vi.spyOn(h.db, 'transaction').mockImplementationOnce(((run: (tx: Db) => Promise<unknown>) =>
      real(async (tx) => {
        await run(tx as unknown as Db);
        throw new Error('connection lost');
      })) as never);
    await expect(send(['', api.handleReactionPost, 'POST', '/reactions', { filmId: ARRIVAL, kind: 'dislike' }], cookie)).rejects.toThrow('connection lost');
    spy.mockRestore();
    expect(await marks()).toEqual(before);
    await send(REMOVALS.at(-1)![0], cookie);
  });
});

describe('DELETE /api/v1/profile', () => {
  const fill = async () => {
    const cookie = await newProfile(rt);
    for (const call of [...WRITES, PICKS[1]!]) expect((await send(call, cookie)).status).toBe(200);
    return cookie;
  };

  it.each([
    ['the person', async (cookie: string) => expect(await read(await send(REMOVALS.at(-1)![0], cookie))).toEqual({ reset: true })],
    ['Admin', async (cookie: string) => expect(await deleteProfile(h.db, profileIdOf(cookie))).toEqual({ deleted: true })],
  ])('removes the log, the marks and the profile in one step for %s', async (_, remove) => {
    const before = await rows();
    const cookie = await fill();
    const transaction = vi.spyOn(h.db, 'transaction');
    const loose = vi.spyOn(h.db, 'delete');
    await remove(cookie);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(loose).not.toHaveBeenCalled();
    transaction.mockRestore();
    loose.mockRestore();
    expect(await rows()).toEqual(before);
  });

  it('leaves the cookie alone, so a late answer cannot take the cookie of a newer profile', async () => {
    const cookie = await fill();
    expect((await send(REMOVALS.at(-1)![0], cookie)).headers.get('set-cookie')).toBeNull();
    expect((await send(WRITES[1]!, cookie)).status).toBe(409);
  });
});

describe('POST /api/v1/session', () => {
  const start = (headers: Record<string, string> = {}) => api.handleSession(rt, request('POST', '/session', {}, headers));
  const profiles = async () => (await rows()).profile!;

  it('starts one profile, and keeps it for its cookie', async () => {
    const before = await profiles();
    const first = await start();
    expect(first.status).toBe(200);
    expect(await read(first)).toEqual({ started: true });
    expect(first.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Lax/);
    const cookie = first.headers.get('set-cookie')!.split(';')[0]!;
    const again = await start({ cookie });
    expect(await read(again)).toEqual({ started: false });
    expect(again.headers.get('set-cookie')).toBeNull();
    expect(await profiles()).toBe(before + 1);

    await dropProfile(cookie);
    const next = (await start({ cookie })).headers.get('set-cookie')!.split(';')[0]!;
    expect(profileIdOf(next)).not.toBe(profileIdOf(cookie));
    expect(await stored(profileIdOf(next))).toBe(true);
  });

  it.each([
    ['another site', { 'sec-fetch-site': 'cross-site' }, 403],
    ['another host of the same site', { 'sec-fetch-site': 'same-site' }, 403],
    ['a foreign origin, from a browser without Sec-Fetch-Site', { host: 'films.example', origin: 'https://other.example' }, 403],
    ['a page with a hidden origin', { origin: 'null' }, 403],
    ['a form', { 'content-type': 'application/x-www-form-urlencoded' }, 415],
  ])('refuses %s, with no row', async (_, headers, status) => {
    const before = await profiles();
    const res = await start(headers);
    expect(res.status).toBe(status);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await profiles()).toBe(before);
  });

  it.each([
    ['its own page', { 'sec-fetch-site': 'same-origin', origin: 'https://films.example', host: 'films.example' }],
    ['its own page behind a proxy that hides https and the host', { host: '127.0.0.1:3000', 'x-forwarded-host': 'films.example', origin: 'https://films.example' }],
    ['its own page behind a proxy that names the default port', { host: 'Films.example:443', origin: 'https://films.example' }],
    ['its own page on another port', { host: 'films.example:8443', origin: 'https://films.example:8443' }],
    ['a command line', {}],
  ])('lets %s start a profile', async (_, headers) => {
    const res = await start(headers);
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).not.toBeNull();
  });

  /** Moves the clock of the server on, so the hourly clean-up is due. */
  const later = (hours: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + hours * 60 * 60 * 1000 });
  const longAgo = (id: string) => h.db.update(profile).set({ lastSeenAt: sql`now() - interval '25 hours'` }).where(eq(profile.id, id));

  // The server cannot know that calls without a cookie come from one browser. One start per browser is the page's part.
  it('starts eight valid empty profiles for eight first calls at once; the seven unused go after a day', async () => {
    const before = await profiles();
    const cookies = (await Promise.all(Array.from({ length: 8 }, () => start()))).map((r) => r.headers.get('set-cookie')!.split(';')[0]!);
    expect(new Set(cookies.map(profileIdOf)).size).toBe(8);
    expect(await profiles()).toBe(before + 8);

    // The browser keeps one of the cookies. Every later call has it, and starts nothing.
    const kept = cookies[7]!;
    const repeats = await Promise.all(Array.from({ length: 8 }, () => start({ cookie: kept })));
    expect(repeats.map((r) => r.headers.get('set-cookie'))).toEqual(Array(8).fill(null));
    expect(await profiles()).toBe(before + 8);

    for (const cookie of cookies) await longAgo(profileIdOf(cookie));
    later(2);
    expect((await start({ cookie: kept })).headers.get('set-cookie')).toBeNull();
    vi.useRealTimers();
    expect(await Promise.all(cookies.map((c) => stored(profileIdOf(c))))).toEqual([...Array(7).fill(false), true]);
  });

  it('removes only profiles that hold nothing and were not seen for a day, at most once an hour', async () => {
    const make = async (fill?: Call) => {
      const cookie = await newProfile(rt);
      if (fill) expect((await send(fill, cookie)).status).toBe(200);
      return profileIdOf(cookie);
    };
    const holding = {
      mark: await make(WRITES[1]),
      series: await make(WRITES[3]),
      log: await make(PICKS[0]),
      answer: await make(['', api.handleProfilePatch, 'PATCH', '/profile', { about: { watchWith: ['alone'], lovedGenres: [], neverGenres: [], eras: [], intensity: null } }]),
      year: await make(WRITES[0]),
      name: await make(),
    };
    await h.db.update(profile).set({ label: 'Living room' }).where(eq(profile.id, holding.name));
    const empty = await make();
    const today = await make();
    for (const id of [...Object.values(holding), empty]) await longAgo(id);

    later(4);
    await start();
    expect(await stored(empty)).toBe(false);
    expect(await stored(today)).toBe(true);
    for (const [what, id] of Object.entries(holding)) expect(await stored(id), what).toBe(true);

    await longAgo(today);
    later(0.5);
    await start();
    expect(await stored(today)).toBe(true);
    later(1);
    await start();
    expect(await stored(today)).toBe(false);
    vi.useRealTimers();
  });

  it('deletes the old TMDB rows on a read of the app too, at most once an hour', async () => {
    const [one] = await h.db.select({ filmId: film.id }).from(film).limit(1);
    const cookie = await newProfile(rt);
    const old = async (days: number) => {
      const fetchedAt = new Date(Date.now() - days * 86_400_000);
      await h.db.insert(tmdbDisplay).values({ ...one!, tmdbId: 1, fetchedAt });
      await h.db.insert(tmdbWatch).values({ ...one!, tmdbId: 1, regions: {}, fetchedAt });
    };
    const left = async () => [await h.db.$count(tmdbDisplay), await h.db.$count(tmdbWatch)];
    const read = () => api.handleLists(rt, new Request('http://localhost/api/v1/profile/lists', { headers: { cookie } }));

    later(8);
    await old(31);
    expect((await read()).status).toBe(200);
    expect(await left()).toEqual([1, 0]);
    await h.db.delete(tmdbDisplay);
    await old(181);
    later(0.5);
    await read();
    expect(await left()).toEqual([1, 1]);
    later(1);
    await read();
    expect(await left()).toEqual([0, 0]);
    vi.useRealTimers();
  });
});

it('only the session and the Admin import insert a profile, and only the session and "Use this profile" set the cookie', () => {
  const src = path.resolve(import.meta.dirname, '../..');
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'));
  const having = (re: RegExp) => files.filter((f) => re.test(readFileSync(path.join(src, f), 'utf8'))).sort();
  expect(having(/\.insert\(profile\)/)).toEqual(['server/admin/marks-io.ts', 'server/session.ts']);
  expect(having(/\bcookieHeader\(/)).toEqual(['server/admin/profiles.ts', 'server/session.ts']);
  expect(having(/\bstartSession\(/)).toEqual(['server/api.ts', 'server/session.ts']);
  expect(readFileSync(path.join(src, 'server/api.ts'), 'utf8').match(/\bstartSession\(/g)).toHaveLength(1);
});
