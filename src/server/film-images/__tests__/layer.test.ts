import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as appRoute from '../../../app/api/v1/film-images/[filmId]/[kind]/[size]/route.ts';
import { EMBEDDING_DIM } from '../../../data/embed/model.ts';
import { purgeTmdb } from '../../../data/tmdb/purge.ts';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixtureCatalog } from '../../../db/fixture-catalog.ts';
import { loadFixtureReleases } from '../../../db/load-fixture.ts';
import { film, profile, tmdbDisplay, tmdbWatch } from '../../../db/schema.ts';
import { byTitle } from '../../../engine/__tests__/fixture-source.ts';
import { handleFresh, handleHealth, handleLists, handleOnboardingGet, handleProfileFresh, handleRecommend, handleSearch, handleTitleSearch } from '../../api.ts';
import { createPgSource } from '../../candidates.ts';
import { filmViews, tmdbShown } from '../../films.ts';
import { requestDay } from '../../request-day.ts';
import { createRuntime, warmUp, type Runtime } from '../../runtime.ts';
import { COOKIE_NAME, signProfileId } from '../../session.ts';
import { filmImagesOn, filmImagesShown, tmdbDisplayOn, tmdbLogoInPlace } from '../layer.ts';
import { pageShowsImages } from '../page.ts';
import { filmImageRoute } from '../route.ts';
import { createImageStore, DAY_MS, filmImageStore, MIN_FREE_BYTES, pathTag, pictureKey } from '../store.ts';
import { sweepFilmImages } from '../sweep.ts';
import { fakeImage, imageHost } from './helpers.ts';

const logo = vi.hoisted(() => ({ path: '' }));
vi.mock('../../../data/tmdb/logo.ts', () => ({
  get TMDB_LOGO() {
    return logo.path;
  },
}));

const BOTH = byTitle('Arrival');
const POSTER_ONLY = byTitle('Paddington 2');
const OLD = byTitle('Dune');
const CHANGED = byTitle('Seven');
const SECRET = 'x'.repeat(32);

let h: DbHandle;
let rt: Runtime;
let root: string;
let cookie: string;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  await loadFixtureReleases(h.db, requestDay());
  const loadEmbedder = async () => ({ model: 'stub', dim: EMBEDDING_DIM, embed: async (texts: string[]) => texts.map(() => new Float32Array(EMBEDDING_DIM).fill(1 / Math.sqrt(EMBEDDING_DIM))) });
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: SECRET, loadEmbedder });
  const [p] = await h.db.insert(profile).values({}).returning({ id: profile.id });
  cookie = `${COOKIE_NAME}=${signProfileId(p!.id, SECRET)}`;
}, 60_000);
afterAll(async () => {
  await h.close();
});
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cm-image-layer-'));
  logo.path = join(root, 'logo.svg');
  writeFileSync(logo.path, '<svg xmlns="http://www.w3.org/2000/svg"/>');
  setSwitches();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
  await h.db.delete(tmdbDisplay);
});

const setSwitches = ({ token = 'test-token', display = '', images = '' } = {}) => {
  vi.stubEnv('TMDB_API_TOKEN', token);
  vi.stubEnv('TMDB_DISPLAY', display);
  vi.stubEnv('FILM_IMAGES', images);
};
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const row = (filmId: string, posterPath: string | null, backdropPath: string | null, days = 1) => ({ filmId, tmdbId: 1, posterPath, backdropPath, backdropAsked: true, voteAverage: 7.71, voteCount: 50, fetchedAt: daysAgo(days) });
const imagesOf = async (id: string) => (await filmViews(h.db, [id]))[0]!.images;

describe('the switches', () => {
  it.each<[string, () => unknown, { images: boolean; rating: boolean }]>([
    ['no token', () => setSwitches({ token: '' }), { images: false, rating: false }],
    ['all of TMDB off', () => setSwitches({ display: 'off' }), { images: false, rating: false }],
    ['no logo', () => { rmSync(logo.path); expect(tmdbLogoInPlace()).toBe(false); }, { images: false, rating: true }],
    ['images off', () => setSwitches({ images: 'off' }), { images: false, rating: true }],
    ['images not set', () => {}, { images: true, rating: true }],
    ['no fresh row with an image', async () => h.db.update(tmdbDisplay).set({ posterPath: null, backdropPath: null }), { images: false, rating: true }],
    ['a row that is too old', async () => h.db.update(tmdbDisplay).set({ fetchedAt: daysAgo(181) }), { images: false, rating: false }],
    ['all in place', () => setSwitches({ display: 'on', images: 'on' }), { images: true, rating: true }],
  ])('%s', async (_name, change, { images, rating }) => {
    await h.db.insert(tmdbDisplay).values(row(BOTH, '/p.jpg', '/b.jpg'));
    await change();
    expect(await filmImagesShown(h.db)).toBe(images);
    expect(await tmdbShown(h.db)).toBe(rating);
    const [view] = await filmViews(h.db, [BOTH]);
    expect('images' in view!).toBe(images);
    expect('tmdb' in view!).toBe(rating);
  });

  it('read no database while the layer is off', async () => {
    const none = {} as DbHandle['db'];
    for (const off of [{ token: '' }, { display: 'off' }]) {
      setSwitches(off);
      expect(tmdbDisplayOn() || filmImagesOn()).toBe(false);
      expect([await filmImagesShown(none), await tmdbShown(none)]).toEqual([false, false]);
    }
    setSwitches({ images: 'off' });
    expect(await filmImagesShown(none)).toBe(false);
  });

  it('decide whether a page shows images and the credit; an error means no', async () => {
    await h.db.insert(tmdbDisplay).values(row(BOTH, '/p.jpg', '/b.jpg'));
    const open = vi.fn(async () => rt);
    for (const off of [{ token: '' }, { display: 'off' }, { images: 'off' }]) {
      setSwitches(off);
      expect(await pageShowsImages(open)).toBe(false);
    }
    expect(open).not.toHaveBeenCalled();
    setSwitches();
    expect(await pageShowsImages(open)).toBe(true);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await pageShowsImages(() => Promise.reject(new Error('no database')))).toBe(false);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it('decide what the address of an image answers', async () => {
    const get = () => appRoute.GET(new Request('http://localhost/x'), { params: Promise.resolve({ filmId: 'x', kind: 'poster', size: 'w154' }) });
    // 400 for a bad id: the layer is on. 404: it is off, and nothing of the request was read.
    expect((await get()).status).toBe(400);
    for (const off of [{ token: '' }, { display: 'off' }, { images: 'off' }]) {
      setSwitches(off);
      expect((await get()).status).toBe(404);
    }
  });
});

describe('the images of a film', () => {
  it('are tags for the addresses, only of images that can be shown', async () => {
    await h.db.insert(tmdbDisplay).values([row(BOTH, '/p.jpg', '/b.jpg'), row(POSTER_ONLY, '/only.jpg', null), row(OLD, '/o.jpg', '/o.jpg', 181), row(CHANGED, '//other.host/x.jpg', '/../x.jpg')]);
    expect(await imagesOf(BOTH)).toEqual({ poster: pathTag('/p.jpg'), backdrop: pathTag('/b.jpg') });
    expect(await imagesOf(POSTER_ONLY)).toEqual({ poster: pathTag('/only.jpg') });
    expect(await imagesOf(OLD)).toBeUndefined();
    expect(await imagesOf(CHANGED)).toBeUndefined();
  });
});

describe('the answers of the app', () => {
  const get = (path: string) => new Request(`http://localhost/api/v1${path}`, { headers: { cookie } });
  const pick = (body: object) => handleRecommend(rt, new Request('http://localhost/api/v1/recommend', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) }));
  /** Every answer as text. Only the random id of a request is taken out. */
  async function answers() {
    const all: Record<string, Response> = {
      'Tonight, a mood': await pick({ company: 'solo', moodId: 'cozy', k: 5 }),
      'Tonight, a text': await pick({ company: 'solo', text: 'a slow film like Arrival', k: 5 }),
      Search: await handleTitleSearch(rt, get('/titles/search?q=the')),
      'the quick search': await handleSearch(rt, get('/films/search?q=arrival')),
      'the release list': await handleFresh(rt, get('/fresh?window=now')),
      'the own release list': await handleProfileFresh(rt, get('/profile/fresh?window=now')),
      'the first films': await handleOnboardingGet(rt, get('/onboarding')),
      'the saved lists': await handleLists(rt, get('/lists')),
      health: await handleHealth(rt),
    };
    const texts: Record<string, string> = {};
    for (const [name, res] of Object.entries(all)) {
      const body = await res.text();
      expect(res.status, `${name}: ${body.slice(0, 200)}`).toBe(200);
      texts[name] = body.replace(/"requestId":"[^"]+"/, '"requestId":""');
    }
    return texts;
  }
  const five = (text: string) => (JSON.parse(text) as { items: Array<{ film: { id: string } }> }).items.map((i) => i.film.id);

  it('are the same bytes with every film rated and pictured, while there is no token or the display is off', async () => {
    const films = await h.db.select({ id: film.id }).from(film);
    const empty = await answers();
    await h.db.insert(tmdbDisplay).values(films.map(({ id }, n) => row(id, `/p${n}.jpg`, `/b${n}.jpg`)));

    for (const off of [{ token: '' }, { display: 'off' }]) {
      setSwitches(off);
      expect(await answers()).toEqual(empty);
    }

    // With images off, the rating is the only thing that is added. No answer holds a stored path or an outside address.
    setSwitches({ images: 'off' });
    const rated = await answers();
    expect(rated['Tonight, a mood']).toContain('"tmdb":');
    expect(Object.values(rated).join()).not.toMatch(/"images"/);
    setSwitches();
    const pictured = await answers();
    expect(pictured['Tonight, a mood']).toContain(`"poster":"`);
    expect(Object.values(pictured).join()).not.toMatch(/tmdb\.org|\/[pb]\d+\.jpg|_path/);
    for (const name of ['Tonight, a mood', 'Tonight, a text']) {
      expect(five(empty[name]!)).toHaveLength(5);
      expect([five(rated[name]!), five(pictured[name]!)]).toEqual([five(empty[name]!), five(empty[name]!)]);
    }
  });
});

describe('the clean-up of files', () => {
  const today = () => Math.floor(Date.now() / DAY_MS);
  const dir = () => join(root, 'tmdb-images');
  const stored = () => (existsSync(dir()) ? readdirSync(dir()).sort() : []);
  const put = (...names: string[]) => {
    mkdirSync(dir(), { recursive: true });
    for (const name of names) writeFileSync(join(dir(), name), fakeImage());
  };
  const newStore = () => createImageStore({ dir: dir(), fetch: imageHost() as typeof fetch, freeBytes: async () => 2 * MIN_FREE_BYTES, log: () => {} });
  const file = (filmId: string, path: string, { kind = 'poster' as 'poster' | 'backdrop', size = 'w154', age = 0 } = {}) => `${pictureKey(filmId, kind, path)}-${size}-${today() - age}`;

  it('keeps one of six files: fresh, and of an image that a fresh row names; the old row goes too', async () => {
    await h.db.insert(tmdbDisplay).values([row(BOTH, '/p.jpg', null), row(OLD, '/o.jpg', null, 181)]);
    const good = file(BOTH, '/p.jpg');
    put(good, file(BOTH, '/p.jpg', { size: 'w342', age: 151 }), file(BOTH, '/before.jpg'), file(CHANGED, '/none.jpg'), `${good}.tmp`, file(OLD, '/o.jpg'));
    expect(await sweepFilmImages(h.db, { store: newStore() })).toMatchObject({ rows: 1 });
    expect(stored()).toEqual([good]);
    expect((await h.db.select().from(tmdbDisplay)).map((r) => r.filmId)).toEqual([BOTH]);
  });

  it('deletes services data of 31 days and keeps 29 days, also with the layer off', async () => {
    setSwitches({ token: '' });
    const watch = (filmId: string, days: number) => ({ filmId, tmdbId: 1, regions: {}, fetchedAt: new Date(Date.now() - days * DAY_MS) });
    await h.db.insert(tmdbWatch).values([watch(BOTH, 29), watch(OLD, 31)]);
    expect(await sweepFilmImages(h.db, { store: newStore() })).toMatchObject({ rows: 1 });
    expect((await h.db.select().from(tmdbWatch)).map((r) => r.filmId)).toEqual([BOTH]);
    await h.db.delete(tmdbWatch);
  });

  it('runs at the start of the server', async () => {
    await h.db.insert(tmdbDisplay).values([row(BOTH, '/p.jpg', null), row(OLD, '/o.jpg', null, 181)]);
    const swept = vi.spyOn(filmImageStore(), 'sweep').mockResolvedValue(0);
    const server = ((globalThis as Record<symbol, { runtime?: Promise<Runtime> }>)[Symbol.for('cinematch.server')] ??= {});
    const before = server.runtime;
    server.runtime = Promise.resolve({ ...rt, scaleCache: null });
    try {
      warmUp();
      await vi.waitFor(() => expect(swept).toHaveBeenCalledWith(new Set([pictureKey(BOTH, 'poster', '/p.jpg')])));
    } finally {
      server.runtime = before;
      swept.mockRestore();
    }
    expect((await h.db.select().from(tmdbDisplay)).map((r) => r.filmId)).toEqual([BOTH]);
  });

  it('keeps every file with the layer off, as long as its row may be kept', async () => {
    setSwitches({ token: '' });
    await h.db.insert(tmdbDisplay).values(row(BOTH, '/p.jpg', '/b.jpg', 179));
    put(file(BOTH, '/p.jpg'), file(BOTH, '/b.jpg', { kind: 'backdrop', size: 'w780' }));
    expect(await sweepFilmImages(h.db, { store: newStore() })).toEqual({ rows: 0, files: 0 });
    expect(stored()).toHaveLength(2);
  });

  it('a purge leaves no row and no file, touches nothing beside the folder, and the address answers 404', async () => {
    const ids = [BOTH, POSTER_ONLY, CHANGED];
    await h.db.insert(tmdbDisplay).values(ids.map((id) => row(id, '/p.jpg', '/b.jpg')));
    put(...ids.flatMap((id) => [file(id, '/p.jpg'), file(id, '/b.jpg', { kind: 'backdrop', size: 'w780' })]));
    writeFileSync(join(root, 'beside'), 'x');
    const store = newStore();
    const route = filmImageRoute({ on: filmImagesOn, runtime: async () => rt, store: () => store });
    const status = async () => (await route(new Request('http://localhost/x'), { params: Promise.resolve({ filmId: BOTH, kind: 'poster', size: 'w154' }) })).status;
    expect(await status()).toBe(200);
    const lines: string[] = [];
    expect(await purgeTmdb(h.db, (l) => void lines.push(l), store)).toBe(3);
    expect(lines).toEqual(['tmdb: 3 rows and 6 image files deleted']);
    expect(await h.db.execute(sql`select 1 from tmdb_display`).then((r) => r.rows)).toEqual([]);
    expect(stored()).toEqual([]);
    expect(existsSync(join(root, 'beside'))).toBe(true);
    expect(await status()).toBe(404);
  });
});
