import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { profile, recommendationLog } from '../../db/schema.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { handleHealth, handleOnboardingGet, handleOnboardingPost, handleProfile, handleReactionPost, handleRecommend, handleSearch, handleTitleSearch } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { COOKIE_NAME, signProfileId } from '../session.ts';

/** Every text embeds to the first film's direction: enough for the parser and the engine. */
const stubEmbedder: Embedder = {
  model: 'stub',
  dim: EMBEDDING_DIM,
  async embed(texts) {
    return texts.map(() => {
      const v = new Float32Array(EMBEDDING_DIM);
      v[0] = 1;
      return v;
    });
  },
};

const SECRET = 'test-secret-test-secret-test-secret';
let h: DbHandle;
let rt: Runtime;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: SECRET, loadEmbedder: async () => stubEmbedder });
}, 60_000);
afterAll(async () => {
  await h.close();
});

const BASE = 'http://localhost/api/v1';
const post = (path: string, body: unknown, cookie?: string) =>
  new Request(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const get = (path: string, cookie?: string) => new Request(`${BASE}${path}`, { headers: cookie ? { cookie } : {} });
/** A JSON response body; the tests check its shape. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (res: Response): Promise<any> => res.json();
/** The `name=value` pair of a response's Set-Cookie header. */
const cookieOf = (res: Response) => res.headers.get('set-cookie')?.split(';')[0];

describe('API v1', () => {
  it('sets a device cookie on the first call and keeps the profile on the next', async () => {
    const first = await handleRecommend(rt, post('/recommend', { moodId: 'cozy', company: 'solo' }));
    expect(first.status).toBe(200);
    const cookie = cookieOf(first)!;
    expect(cookie).toMatch(new RegExp(`^${COOKIE_NAME}=`));
    expect(first.headers.get('set-cookie')).toContain('HttpOnly');
    const body = await read(first);
    expect(body.items).toHaveLength(5);
    for (const item of body.items) {
      expect(item.film.title).toEqual(expect.any(String));
      expect(item.reasons.length).toBeGreaterThan(0);
    }

    const second = await handleRecommend(rt, post('/recommend', { moodId: 'tense' }, cookie));
    expect(second.headers.get('set-cookie')).toBeNull();
    const logs = await h.db.select().from(recommendationLog).where(eq(recommendationLog.id, (await read(second)).requestId));
    expect(logs).toHaveLength(1);
    const id = decodeURIComponent(cookie.split('=')[1]!).split('.')[0];
    expect(logs[0]!.profileId).toBe(id);
  });

  it('starts a new profile when the cookie is tampered with', async () => {
    const [{ id }] = (await h.db.insert(profile).values({}).returning({ id: profile.id })) as [{ id: string }];
    const good = `${COOKIE_NAME}=${encodeURIComponent(signProfileId(id, SECRET))}`;
    expect((await handleProfile(rt, get('/profile', good))).headers.get('set-cookie')).toBeNull();
    const forged = `${COOKIE_NAME}=${encodeURIComponent(signProfileId(id, 'another-secret-another-secret-0000'))}`;
    const res = await handleProfile(rt, get('/profile', forged));
    const fresh = cookieOf(res)!;
    expect(fresh).toBeDefined();
    expect(decodeURIComponent(fresh.split('=')[1]!).split('.')[0]).not.toBe(id);
    expect(await read(res)).toMatchObject({ marked: 0, liked: 0 });
  });

  it('starts a new profile when the cookie value is not valid URI encoding', async () => {
    const res = await handleProfile(rt, get('/profile', `${COOKIE_NAME}=%`));
    expect(res.status).toBe(200);
    expect(cookieOf(res)).toBeDefined();
  });

  it('answers 400 to an invalid body', async () => {
    for (const body of [{ moodId: 'sleepy' }, { company: 'crowd' }, { maxRuntimeMin: -5 }, { extra: true }, 'not json']) {
      const res = await handleRecommend(rt, post('/recommend', body));
      expect(res.status).toBe(400);
      expect((await read(res)).error.code).toMatch(/^invalid_/);
    }
  });

  it('returns five picks for a free-text request and echoes what it understood', async () => {
    const res = await handleRecommend(rt, post('/recommend', { text: 'a quiet film about the sea for two, under 2 hours' }));
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.items).toHaveLength(5);
    expect(body.understood).toMatchObject({ company: 'couple', maxRuntimeMin: 120 });
    for (const item of body.items) expect(item.film.runtimeMin).toBeLessThanOrEqual(120);
  });

  it('answers random letters with the could-not-understand state, and a rare real word with films', async () => {
    const unclear = await read(await handleRecommend(rt, post('/recommend', { text: 'xqzvbn flurpgrock' })));
    expect(unclear.items).toEqual([]);
    expect(unclear.understood.unclear).toBe(true);
    const rare = await read(await handleRecommend(rt, post('/recommend', { text: 'a polite bear' })));
    expect(rare.items.length).toBeGreaterThan(0);
    expect(rare.understood.unclear).toBeUndefined();
    // A mood button with the same letters still picks by the mood.
    expect((await read(await handleRecommend(rt, post('/recommend', { moodId: 'cozy', text: 'xqzvbn flurpgrock' })))).items.length).toBeGreaterThan(0);
  });

  it('answers 503 for free text when the model is not available, and still serves moods', async () => {
    const noModel = await createRuntime({ db: h.db, source: rt.source, cookieSecret: SECRET, loadEmbedder: () => Promise.reject(new Error('model missing')) });
    const res = await handleRecommend(noModel, post('/recommend', { text: 'a dark thriller' }));
    expect(res.status).toBe(503);
    expect((await read(res)).error.code).toBe('model_unavailable');
    expect(noModel.modelState()).toBe('unavailable');
    expect((await handleRecommend(noModel, post('/recommend', { moodId: 'scary' }))).status).toBe(200);
  });

  it('runs onboarding: 15 films to mark, marks stored, loved films shape and leave the picks', async () => {
    const start = await handleOnboardingGet(rt, get('/onboarding'));
    const cookie = cookieOf(start)!;
    const { films, marks, minMarks } = await read(start);
    expect(films).toHaveLength(15);
    expect(new Set(films.map((f: { id: string }) => f.id)).size).toBe(15);
    expect(marks).toEqual([]);
    expect(minMarks).toBe(10);

    const loved = [byTitle('Arrival'), byTitle('Predestination')];
    const saved = await handleOnboardingPost(rt, post('/onboarding', { marks: [...loved.map((filmId) => ({ filmId, kind: 'love' })), { filmId: byTitle('Primer'), kind: 'dislike' }] }, cookie));
    expect(await read(saved)).toMatchObject({ marked: 3, tasteFilms: 3, liked: 2 });
    const again = await read(await handleOnboardingGet(rt, get('/onboarding', cookie)));
    expect(again.marks).toHaveLength(3);

    const picks = await read(await handleRecommend(rt, post('/recommend', { moodId: 'mind_bending' }, cookie)));
    const ids = picks.items.map((i: { film: { id: string } }) => i.film.id);
    for (const id of loved) expect(ids).not.toContain(id);

    const bad = await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: 'Q1', kind: 'love' }] }, cookie));
    expect(bad.status).toBe(400);
    expect((await read(bad)).error.code).toBe('unknown_film');
  });

  it('finds films by a partial title and reports health', async () => {
    const res = await read(await handleSearch(rt, get('/films/search?q=arriv')));
    expect(res.films[0].title).toBe('Arrival');
    expect((await read(await handleSearch(rt, get('/films/search?q=a')))).films).toEqual([]);
    expect((await read(await handleSearch(rt, get('/films/search?q=amelie')))).films[0].title).toBe('Amélie');
    // At most eight films, only films with an embedding, and no films found through a person.
    const wide = await read(await handleSearch(rt, get('/films/search?q=the')));
    expect(wide.films).toHaveLength(8);
    expect(Object.keys(wide)).toEqual(['films']);
    const embedded = new Set((await h.db.execute<{ id: string }>(sql`select film_id as id from film_embedding`)).rows.map((r) => r.id));
    for (const f of wide.films) expect(embedded.has(f.id)).toBe(true);
    expect((await read(await handleSearch(rt, get('/films/search?q=villeneuve')))).films).toEqual([]);
    const health = await read(await handleHealth(rt));
    expect(health).toMatchObject({ ok: true, films: 48, catalogVersion: 'fixture-1' });
  });
});

describe('title search', () => {
  it('returns films with the profile state, and person hits with their role', async () => {
    const start = await handleTitleSearch(rt, get('/search?q=memento'));
    expect(start.status).toBe(200);
    const cookie = cookieOf(start)!;
    const first = await read(start);
    expect(first.query).toBe('memento');
    expect(first.results[0]).toMatchObject({ kind: 'film', match: 'exact', film: { title: 'Memento' }, state: { seen: false, rating: null, onList: false } });

    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Memento'), kind: 'seen', rating: 6 }, cookie));
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Arrival'), kind: 'watchlist' }, cookie));
    expect((await read(await handleTitleSearch(rt, get('/search?q=memento', cookie)))).results[0].state).toEqual({ seen: true, rating: 6, onList: false });
    const byPerson = (await read(await handleTitleSearch(rt, get('/search?q=villeneuve', cookie)))).results;
    expect(byPerson.map((r: { film: { title: string } }) => r.film.title)).toEqual(['Dune', 'Arrival', 'Sicario', 'Prisoners']);
    expect(byPerson[1]).toMatchObject({ match: 'person', via: { name: 'Denis Villeneuve', role: 'director' }, state: { seen: false, onList: true } });
    // A loved film counts as seen and keeps its rating.
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Memento'), kind: 'seen', rating: 9 }, cookie));
    expect((await read(await handleTitleSearch(rt, get('/search?q=memento', cookie)))).results[0].state).toEqual({ seen: true, rating: 9, onList: false });
  });

  it('checks the limit and answers a short query with no results', async () => {
    for (const limit of ['0', '31', '2.5', 'x']) {
      const res = await handleTitleSearch(rt, get(`/search?q=dune&limit=${limit}`));
      expect(res.status).toBe(400);
      expect((await read(res)).error.code).toBe('invalid_request');
    }
    expect((await read(await handleTitleSearch(rt, get('/search?q=the&limit=3')))).results).toHaveLength(3);
    expect(await read(await handleTitleSearch(rt, get('/search?q=a')))).toEqual({ query: 'a', results: [] });
    expect((await read(await handleTitleSearch(rt, get('/search?q=zzqx')))).results).toEqual([]);
  });
});

describe('taste count', () => {
  it('counts card reactions that shape the taste next to onboarding marks', async () => {
    const start = await handleOnboardingGet(rt, get('/onboarding'));
    const cookie = cookieOf(start)!;
    await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: byTitle('Arrival'), kind: 'love' }, { filmId: byTitle('Primer'), kind: 'not_seen' }] }, cookie));
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ marked: 2, tasteFilms: 1 });
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Memento'), kind: 'seen', rating: 9 }, cookie));
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Speed'), kind: 'hide' }, cookie));
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ marked: 2, tasteFilms: 2 });
  });
});

describe('onboarding marks', () => {
  it('clears a film the user un-marked on a later visit', async () => {
    const cookie = cookieOf(await handleOnboardingGet(rt, get('/onboarding')))!;
    const [a, b, c] = ['Arrival', 'Primer', 'Memento'].map(byTitle);
    await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: a, kind: 'love' }, { filmId: b, kind: 'dislike' }] }, cookie));
    const saved = await read(await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: a, kind: 'love' }, { filmId: c, kind: 'not_seen' }], cleared: [b] }, cookie)));
    expect(saved).toMatchObject({ marked: 2, tasteFilms: 1 });
    const marks = (await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).marks.map((m: { filmId: string }) => m.filmId);
    expect(marks.sort()).toEqual([a, c].sort());
  });

  it('counts a "seen" mark toward the minimum without changing the taste', async () => {
    const cookie = cookieOf(await handleOnboardingGet(rt, get('/onboarding')))!;
    const [a, b] = ['Arrival', 'Primer'].map(byTitle);
    expect(await read(await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: a, kind: 'love' }] }, cookie)))).toMatchObject({ marked: 1, tasteFilms: 1 });
    expect(await read(await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: b, kind: 'seen' }] }, cookie)))).toMatchObject({ marked: 2, tasteFilms: 1, liked: 1 });
    const marks = (await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).marks;
    expect(marks).toContainEqual({ filmId: b, kind: 'seen' });
  });

  it('clears one un-marked film on its own, with no other mark sent', async () => {
    const cookie = cookieOf(await handleOnboardingGet(rt, get('/onboarding')))!;
    const [a, b] = ['Arrival', 'Primer'].map(byTitle);
    await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: a, kind: 'love' }, { filmId: b, kind: 'love' }] }, cookie));
    expect(await read(await handleOnboardingPost(rt, post('/onboarding', { marks: [], cleared: [b] }, cookie)))).toMatchObject({ marked: 1, tasteFilms: 1 });
    expect((await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).marks.map((m: { filmId: string }) => m.filmId)).toEqual([a]);
    expect((await handleOnboardingPost(rt, post('/onboarding', { marks: [], cleared: [] }, cookie))).status).toBe(400);
  });
});
