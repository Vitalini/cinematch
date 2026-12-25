import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { profile, recommendationLog } from '../../db/schema.ts';
import { byTitle, fixtureTaggedCandidates } from '../../engine/__tests__/fixture-source.ts';
import { ageFloor } from '../../engine/age.ts';
import { childOk, familyFilm } from '../../engine/filters.ts';
import { freshWindow } from '../../engine/fresh.ts';
import { AXES, MOOD_IDS } from '../../engine/moods.ts';
import { loadFixtureReleases, readFixtureSeries } from '../../db/load-fixture.ts';
import { handleBadges, handleFresh, handleHealth, handleLists, handleOnboardingGet, handleOnboardingPost, handleProfile, handleProfileDelete, handleProfileFresh, handleProfilePatch, handleReactionPost, handleRecommend, handleSearch, handleSeriesWatchDelete, handleSeriesWatchPut, handleStats, handleTitleSearch, lovedSeeds, searchPerson, seedFilm } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import { requestDay } from '../request-day.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import type { Llm } from '../../llm/client.ts';
import { t } from '../../i18n/index.ts';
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

  it('echoes the decade, the applied words, the dropped phrases and the words ranked by meaning', async () => {
    const ask = async (text: string) => read(await handleRecommend(rt, post('/recommend', { text })));
    const slow = await ask('a slow 2010s film about the sea, not depressing');
    expect(slow.understood).toMatchObject({ era: { from: 2010, to: 2019 }, applied: ['not_dark', 'slow'], semantic: true });
    for (const item of slow.items) expect(item.film.year).toBeGreaterThanOrEqual(2010);
    const dropped = await ask('a light but dark comedy series, newer');
    expect(dropped.understood.dropped).toEqual([
      { phrase: 'newer', reason: 'needs_film' },
      { phrase: 'series', reason: 'series' },
      { phrase: 'dark', reason: 'conflict', with: 'light' },
    ]);
    expect(dropped.understood).not.toHaveProperty('semantic');
    expect((await ask('something cozy')).understood).not.toHaveProperty('applied');
  });

  it('gives the same picks on any request day, and marks the fresh films among them', async () => {
    const ask = async (body: object) => (await read(await handleRecommend(rt, post('/recommend', body)))).items as Array<{ film: { id: string; fresh?: true }; why: string }>;
    const drama = { text: 'a drama from 2023' };
    const bodies = [...MOOD_IDS.map((moodId) => ({ moodId })), drama];
    const shown = (items: Awaited<ReturnType<typeof ask>>) => items.map((i) => [i.film.id, i.why]);
    const before = [];
    for (const body of bodies) before.push(shown(await ask(body)));
    vi.stubEnv('CINEMATCH_TODAY', '2024-06-01');
    try {
      for (const [i, body] of bodies.entries()) expect(shown(await ask(body))).toEqual(before[i]);
      const marked = (await ask(drama)).filter((i) => i.film.fresh);
      expect(marked.map((i) => i.film.id)).toEqual([byTitle('Perfect Days')]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('bounds the release by a recency word or a year from the request day, and never fills up with older films', async () => {
    const ask = async (text: string) => read(await handleRecommend(rt, post('/recommend', { text })));
    const { from } = freshWindow(requestDay());
    const fresh = await ask('something new');
    expect(fresh.understood.releasedSince).toBe(from);
    // The newest fixture film is from 2023.
    expect(fresh.items).toEqual([]);
    const dated = await ask('a film from 2016');
    expect(dated.understood).toMatchObject({ era: { from: 2016, to: 2016 } });
    expect(dated.items.length).toBeGreaterThan(0);
    for (const item of dated.items) expect(item.film.year).toBe(2016);
  });

  it('serves the next five with the shown films excluded, and rejects a bad exclude list', async () => {
    const page = async (body: object) => read(await handleRecommend(rt, post('/recommend', { moodId: 'tense', ...body })));
    const idsOf = (p: { items: Array<{ film: { id: string } }> }) => p.items.map((i) => i.film.id);
    const first = idsOf(await page({}));
    expect(first).toHaveLength(5);
    const second = idsOf(await page({ exclude: first }));
    expect(second.length).toBeGreaterThan(0);
    expect(second.filter((id) => first.includes(id))).toEqual([]);
    const third = idsOf(await page({ exclude: [...first, ...second] }));
    expect(third.filter((id) => first.includes(id) || second.includes(id))).toEqual([]);
    // Unknown films are ignored; an empty list is the first page.
    expect(idsOf(await page({ exclude: ['Q1', 'Q999999999'] }))).toEqual(first);
    expect(idsOf(await page({ exclude: [] }))).toEqual(first);
    const tooMany = Array.from({ length: 101 }, (_, i) => `Q${i + 1}`);
    expect((await handleRecommend(rt, post('/recommend', { moodId: 'tense', exclude: tooMany }))).status).toBe(400);
    expect((await handleRecommend(rt, post('/recommend', { moodId: 'tense', exclude: tooMany.slice(0, 100) }))).status).toBe(200);
    expect((await handleRecommend(rt, post('/recommend', { moodId: 'tense', exclude: ['tt0111161'] }))).status).toBe(400);
    expect((await handleRecommend(rt, post('/recommend', { moodId: 'tense', exclude: [`Q${'9'.repeat(40)}`] }))).status).toBe(400);
  });

  it('answers a person, a seed, a series, a close spelling and unread text honestly', async () => {
    const ask = async (text: string) => read(await handleRecommend(rt, post('/recommend', { text })));
    const villeneuve = await ask('Villeneuve');
    expect(villeneuve.understood.person).toMatchObject({ name: 'Denis Villeneuve', role: 'director' });
    expect(villeneuve.understood).not.toHaveProperty('moodId');
    expect(villeneuve.items.map((i: { film: { title: string } }) => i.film.title).sort()).toEqual(['Arrival', 'Dune', 'Prisoners', 'Sicario']);
    for (const text of ['Miyazaki', 'a feel-good sports film']) expect((await ask(text)).understood, text).not.toHaveProperty('person');
    const like = await ask('like Arrival');
    expect(like.understood.seed).toMatchObject({ title: 'Arrival', year: 2016 });
    expect(like.items.length).toBeGreaterThan(0);
    const series = await ask('like Breaking Bad');
    expect(series.understood.series).toMatchObject({ title: 'Breaking Bad' });
    expect(series.items).toEqual([]);
    const close = await ask('like Arival');
    expect(close.understood.didYouMean).toMatchObject({ phrase: 'Arival', title: 'Arrival', year: 2016 });
    expect(close.understood).not.toHaveProperty('seed');
    expect(close.items).toEqual([]);
    const unread = await ask('asdfgh');
    expect(unread.understood.unclear).toBe(true);
    expect(unread.understood.semantic).toBeUndefined();
    expect(unread.items).toEqual([]);
    expect((await ask('like Zzyzx Road Story')).understood.dropped).toEqual([{ phrase: 'Zzyzx Road Story', reason: 'no_title' }]);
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

  it('keeps a mark that is saved while the text is read', async () => {
    const text = 'a quiet film about the sea';
    const first = await handleRecommend(rt, post('/recommend', { text }));
    const cookie = cookieOf(first)!;
    const filmId = (await read(first)).items[0].film.id as string;
    let marked = false;
    const embedder: Embedder = {
      ...stubEmbedder,
      async embed(texts, ...rest) {
        // The load of the model embeds other texts first.
        if (!marked && texts.some((t) => t.includes(text))) {
          marked = true;
          expect((await handleReactionPost(rt, post('/reactions', { filmId, kind: 'dislike' }, cookie))).status).toBe(200);
        }
        return stubEmbedder.embed(texts, ...rest);
      },
    };
    const slow = await createRuntime({ db: h.db, source: rt.source, cookieSecret: SECRET, loadEmbedder: async () => embedder });
    const { items } = await read(await handleRecommend(slow, post('/recommend', { text }, cookie)));
    expect(marked).toBe(true);
    expect(items.length).toBeGreaterThan(0);
    expect(items.map((i: { film: { id: string } }) => i.film.id)).not.toContain(filmId);
  });

  it('answers 503 for free text when the model is not available, and still serves moods', async () => {
    const noModel = await createRuntime({ db: h.db, source: rt.source, cookieSecret: SECRET, loadEmbedder: () => Promise.reject(new Error('model missing')) });
    const res = await handleRecommend(noModel, post('/recommend', { text: 'a dark thriller' }));
    expect(res.status).toBe(503);
    expect((await read(res)).error.code).toBe('model_unavailable');
    expect(noModel.modelState()).toBe('unavailable');
    expect((await handleRecommend(noModel, post('/recommend', { moodId: 'scary' }))).status).toBe(200);
  });

  it('runs onboarding: 30 films to rate, ratings stored, loved films shape and leave the picks', async () => {
    const start = await handleOnboardingGet(rt, get('/onboarding'));
    const cookie = cookieOf(start)!;
    const { films, ratings, minMarks } = await read(start);
    expect(films).toHaveLength(30);
    expect(new Set(films.map((f: { id: string }) => f.id)).size).toBe(30);
    expect(ratings).toEqual([]);
    expect(minMarks).toBe(10);

    const loved = [byTitle('Arrival'), byTitle('Predestination')];
    const saved = await handleOnboardingPost(rt, post('/onboarding', { marks: [...loved.map((filmId) => ({ filmId, kind: 'love' })), { filmId: byTitle('Primer'), kind: 'dislike' }] }, cookie));
    expect(await read(saved)).toMatchObject({ marked: 3, tasteFilms: 3, liked: 2 });
    const again = await read(await handleOnboardingGet(rt, get('/onboarding', cookie)));
    expect(again.ratings).toHaveLength(3);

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
    expect(Object.keys(wide)).toEqual(['films', 'closest']);
    const embedded = new Set((await h.db.execute<{ id: string }>(sql`select film_id as id from film_embedding`)).rows.map((r) => r.id));
    for (const f of wide.films) expect(embedded.has(f.id)).toBe(true);
    expect((await read(await handleSearch(rt, get('/films/search?q=villeneuve')))).films).toEqual([]);
    const health = await read(await handleHealth(rt));
    expect(health).toMatchObject({ ok: true, films: 48, series: 8, catalogVersion: 'fixture-1' });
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
    expect((await read(await handleTitleSearch(rt, get('/search?q=memento', cookie)))).results[0].state).toEqual({ seen: true, rating: 6, seenKind: 'seen', onList: false });
    const byPerson = (await read(await handleTitleSearch(rt, get('/search?q=villeneuve', cookie)))).results;
    expect(byPerson.map((r: { film: { title: string } }) => r.film.title)).toEqual(['Dune', 'Arrival', 'Sicario', 'Prisoners']);
    expect(byPerson[1]).toMatchObject({ match: 'person', via: { name: 'Denis Villeneuve', role: 'director' }, state: { seen: false, onList: true } });
    // A loved film counts as seen and keeps its rating.
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Memento'), kind: 'seen', rating: 9 }, cookie));
    expect((await read(await handleTitleSearch(rt, get('/search?q=memento', cookie)))).results[0].state).toEqual({ seen: true, rating: 9, seenKind: 'love', onList: false });
    // An unrated dislike (from the Taste page) says so, so an undo can put it back as it was.
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Memento'), kind: 'dislike' }, cookie));
    expect((await read(await handleTitleSearch(rt, get('/search?q=memento', cookie)))).results[0].state).toEqual({ seen: true, rating: null, seenKind: 'dislike', onList: false });
  });

  it('gives the films of a person, and the loved films that can start a request', async () => {
    const start = await handleTitleSearch(rt, get('/search?q=villeneuve'));
    const cookie = cookieOf(start)!;
    const { people, results } = await read(start);
    expect(people).toEqual([expect.objectContaining({ name: 'Denis Villeneuve', role: 'director', films: 4 })]);
    const profileId = decodeURIComponent(cookie.split('=')[1]!).split('.')[0]!;
    expect((await searchPerson(rt, profileId, people[0].id))!.results).toEqual(results);
    expect(await searchPerson(rt, profileId, 'Q1')).toBeNull();

    expect(await lovedSeeds(rt, profileId)).toEqual([]);
    for (const [title, kind] of [['Dune', 'love'], ['Sicario', 'seen'], ['Memento', 'love']] as const) await handleReactionPost(rt, post('/reactions', { filmId: byTitle(title), kind }, cookie));
    expect((await lovedSeeds(rt, profileId)).map((f) => f.title)).toEqual(['Memento', 'Dune']);
    expect(await lovedSeeds(rt, profileId, 1)).toHaveLength(1);
    expect(await seedFilm(rt, byTitle('Dune'))).toEqual({ id: byTitle('Dune'), title: 'Dune', year: 2021 });
    expect(await seedFilm(rt, 'Q1')).toBeNull();
  });

  it('checks the limit and answers a short query with no results', async () => {
    for (const limit of ['0', '31', '2.5', 'x']) {
      const res = await handleTitleSearch(rt, get(`/search?q=dune&limit=${limit}`));
      expect(res.status).toBe(400);
      expect((await read(res)).error.code).toBe('invalid_request');
    }
    expect((await read(await handleTitleSearch(rt, get('/search?q=the&limit=3')))).results).toHaveLength(3);
    expect(await read(await handleTitleSearch(rt, get('/search?q=a')))).toEqual({ query: 'a', results: [], people: [], closest: false });
    expect((await read(await handleTitleSearch(rt, get('/search?q=zzqx')))).results).toEqual([]);
  });

  it('says when the hits are only the closest titles, on both endpoints', async () => {
    const films = async (q: string) => read(await handleSearch(rt, get(`/films/search?q=${encodeURIComponent(q)}`)));
    const found = async (q: string) => read(await handleTitleSearch(rt, get(`/search?q=${encodeURIComponent(q)}`)));
    const exact = await films('arrival');
    expect(exact.films[0].title).toBe('Arrival');
    expect(exact.closest).toBe(false);
    const typo = await films('Arival');
    expect(typo.closest).toBe(true);
    expect(typo.films.map((f: { title: string }) => f.title)).toContain('Arrival');
    expect((await found('arrival')).closest).toBe(false);
    expect((await found('arriv')).closest).toBe(false);
    expect((await found('Arival')).closest).toBe(true);
    // A person's films alone, and no hit at all, are not "closest titles".
    expect(await found('villeneuve')).toMatchObject({ closest: false });
    expect(await found('zzqx')).toMatchObject({ results: [], closest: false });
    expect((await films('zzqx')).closest).toBe(false);
  });
});

describe('taste count', () => {
  it('counts films rated on any screen; a hidden or watchlisted film is not rated', async () => {
    const start = await handleOnboardingGet(rt, get('/onboarding'));
    const cookie = cookieOf(start)!;
    await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: byTitle('Arrival'), kind: 'love' }, { filmId: byTitle('Primer'), kind: 'seen' }] }, cookie));
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ marked: 2, tasteFilms: 1 });
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Memento'), kind: 'seen', rating: 9 }, cookie));
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Speed'), kind: 'hide' }, cookie));
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Dune'), kind: 'watchlist' }, cookie));
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ marked: 3, tasteFilms: 3 });
  });
});

describe('onboarding marks', () => {
  it('clears a film the user un-marked on a later visit', async () => {
    const cookie = cookieOf(await handleOnboardingGet(rt, get('/onboarding')))!;
    const [a, b, c] = ['Arrival', 'Primer', 'Memento'].map(byTitle);
    await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: a, kind: 'love' }, { filmId: b, kind: 'dislike' }] }, cookie));
    const saved = await read(await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: a, kind: 'love' }, { filmId: c, kind: 'seen' }], cleared: [b] }, cookie)));
    expect(saved).toMatchObject({ marked: 2, tasteFilms: 1 });
    const rated = (await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).ratings.map((m: { filmId: string }) => m.filmId);
    expect(rated.sort()).toEqual([a, c].sort());
  });

  it('counts a "seen" mark toward the minimum without changing the taste', async () => {
    const cookie = cookieOf(await handleOnboardingGet(rt, get('/onboarding')))!;
    const [a, b] = ['Arrival', 'Primer'].map(byTitle);
    expect(await read(await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: a, kind: 'love' }] }, cookie)))).toMatchObject({ marked: 1, tasteFilms: 1 });
    expect(await read(await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: b, kind: 'seen' }] }, cookie)))).toMatchObject({ marked: 2, tasteFilms: 1, liked: 1 });
    const { ratings } = await read(await handleOnboardingGet(rt, get('/onboarding', cookie)));
    expect(ratings).toContainEqual({ filmId: b, level: 'ok', kind: 'seen', rating: null });
  });

  it('clears one un-marked film on its own, with no other mark sent', async () => {
    const cookie = cookieOf(await handleOnboardingGet(rt, get('/onboarding')))!;
    const [a, b] = ['Arrival', 'Primer'].map(byTitle);
    await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: a, kind: 'love' }, { filmId: b, kind: 'love' }] }, cookie));
    expect(await read(await handleOnboardingPost(rt, post('/onboarding', { marks: [], cleared: [b] }, cookie)))).toMatchObject({ marked: 1, tasteFilms: 1 });
    expect((await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).ratings.map((m: { filmId: string }) => m.filmId)).toEqual([a]);
    expect((await handleOnboardingPost(rt, post('/onboarding', { marks: [], cleared: [] }, cookie))).status).toBe(400);
  });

  it('refuses "not seen", which is no longer a mark', async () => {
    const cookie = cookieOf(await handleOnboardingGet(rt, get('/onboarding')))!;
    const res = await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: byTitle('Arrival'), kind: 'not_seen' }] }, cookie));
    expect(res.status).toBe(400);
    expect((await read(res)).error.code).toBe('invalid_request');
  });

  it('returns the level of films rated from a card, old 1-10 ratings in bands', async () => {
    const cookie = cookieOf(await handleOnboardingGet(rt, get('/onboarding')))!;
    const [a, b, c] = ['Arrival', 'Primer', 'Memento'].map(byTitle);
    await handleReactionPost(rt, post('/reactions', { filmId: a, kind: 'seen', rating: 9 }, cookie));
    await handleReactionPost(rt, post('/reactions', { filmId: b, kind: 'seen', rating: 6 }, cookie));
    await handleReactionPost(rt, post('/reactions', { filmId: c, kind: 'dislike' }, cookie));
    const { ratings } = await read(await handleOnboardingGet(rt, get('/onboarding', cookie)));
    expect(new Map(ratings.map((r: { filmId: string; level: string }) => [r.filmId, r.level]))).toEqual(new Map([[a, 'loved'], [b, 'ok'], [c, 'not_for_me']]));
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ marked: 3 });
  });
});

describe('theme packs and badges', () => {
  it('lists the visible themes with a pack flag, and loads a pack with the ratings of its films', async () => {
    const cookie = cookieOf(await handleOnboardingGet(rt, get('/onboarding')))!;
    const { themes } = await read(await handleOnboardingGet(rt, get('/onboarding', cookie)));
    expect(themes).toEqual(['comedy', 'drama', 'thriller', 'crime', '2000s', '2010s'].map((id) => ({ id, pack: true })));
    const first = (await read(await handleOnboardingGet(rt, get('/onboarding?pack=drama', cookie)))).films[0].id;
    await handleReactionPost(rt, post('/reactions', { filmId: first, kind: 'love' }, cookie));
    const pack = await read(await handleOnboardingGet(rt, get('/onboarding?pack=drama', cookie)));
    expect(pack.films.length).toBeGreaterThanOrEqual(10);
    expect(pack.films.every((f: { genres: string[] }) => f.genres.includes('drama'))).toBe(true);
    expect(pack.ratings).toEqual([{ filmId: first, level: 'loved', kind: 'love', rating: null }]);
    expect(Object.keys(pack).sort()).toEqual(['films', 'ratings']);
  });

  it('answers 400 unknown_theme for an unknown pack, and 404 no_pack for a hidden theme or one with no pack', async () => {
    const unknown = await handleOnboardingGet(rt, get('/onboarding?pack=nope'));
    expect(unknown.status).toBe(400);
    expect((await read(unknown)).error.code).toBe('unknown_theme');
    for (const id of ['horror', 'series']) {
      const res = await handleOnboardingGet(rt, get(`/onboarding?pack=${id}`));
      expect(res.status).toBe(404);
      expect((await read(res)).error.code).toBe('no_pack');
    }
  });

  it('answers two badges for each visible theme', async () => {
    const res = await handleBadges(rt, get('/badges'));
    expect(res.status).toBe(200);
    const badges = await read(res);
    expect(badges).toHaveLength(12);
    expect(badges.slice(0, 2)).toEqual([
      { themeId: 'comedy', kind: 'rated', count: 0, goal: 10, earned: false },
      { themeId: 'comedy', kind: 'loved', count: 0, goal: 10, earned: false },
    ]);
  });
});

const patch = (body: unknown, cookie: string) => new Request(`${BASE}/profile`, { method: 'PATCH', headers: { 'content-type': 'application/json', cookie }, body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('year of birth', () => {
  it('sets, changes and removes the year, and shows it on the profile and onboarding', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ birthYear: null });
    const saved = await handleProfilePatch(rt, patch({ birthYear: 1990 }, cookie));
    expect(saved.status).toBe(200);
    expect(await read(saved)).toMatchObject({ marked: 0, tasteFilms: 0 });
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ birthYear: 1990 });
    expect(await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).toMatchObject({ birthYear: 1990 });
    await handleProfilePatch(rt, patch({ birthYear: 2016 }, cookie));
    expect((await read(await handleProfile(rt, get('/profile', cookie)))).birthYear).toBe(2016);
    await handleProfilePatch(rt, patch({ birthYear: null }, cookie));
    expect((await read(await handleProfile(rt, get('/profile', cookie)))).birthYear).toBeNull();
  });

  it('refuses a year before 1900 or after this year, a fraction, a string and extra fields', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    for (const body of [{ birthYear: 1899 }, { birthYear: new Date().getUTCFullYear() + 1 }, { birthYear: 1990.5 }, { birthYear: '1990' }, {}, { birthYear: 1990, extra: 1 }, '{']) {
      const res = await handleProfilePatch(rt, patch(body, cookie));
      expect(res.status).toBe(400);
      expect((await read(res)).error.code).toMatch(/^invalid_/);
    }
    expect((await read(await handleProfile(rt, get('/profile', cookie)))).birthYear).toBeNull();
  });

  it('offers a viewer under 13 only films that pass the child rule at their age', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    const year = new Date().getUTCFullYear();
    await handleProfilePatch(rt, patch({ birthYear: year - 9 }, cookie));
    const { films } = await read(await handleOnboardingGet(rt, get('/onboarding', cookie)));
    expect(films.length).toBeGreaterThan(0);
    for (const f of films) expect(childOk(fixtureTaggedCandidates.find((c) => c.id === f.id)!, ageFloor(year - 9, year))).toBe(true);
  });

  it('says when an age rule filters the picks: child-safe under 13, teen-safe from 13 to 17, nothing for an adult', async () => {
    const thisYear = new Date().getUTCFullYear();
    for (const [birthYear, suitability] of [[thisYear - 10, 'child'], [thisYear - 16, 'teen'], [thisYear - 40, undefined]] as const) {
      const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
      await handleProfilePatch(rt, patch({ birthYear }, cookie));
      const { understood } = await read(await handleRecommend(rt, post('/recommend', { moodId: 'cozy', company: 'solo' }, cookie)));
      expect(understood.suitability).toBe(suitability);
    }
    const anyone = await read(await handleRecommend(rt, post('/recommend', { moodId: 'cozy', company: 'kids' })));
    expect(anyone.understood).not.toHaveProperty('suitability');
  });

  it('adds the average of the loved films on the four axes from five loved films on', async () => {
    const loved = fixtureTaggedCandidates.filter((c) => c.mood).slice(0, 5);
    const start = await handleOnboardingPost(rt, post('/onboarding', { marks: loved.slice(0, 4).map((c) => ({ filmId: c.id, kind: 'love' })) }));
    const cookie = cookieOf(start)!;
    expect(await read(start)).not.toHaveProperty('lovedAxes');
    const { liked, lovedAxes } = await read(await handleOnboardingPost(rt, post('/onboarding', { marks: [{ filmId: loved[4]!.id, kind: 'love' }] }, cookie)));
    expect(liked).toBe(5);
    for (const axis of AXES) expect(lovedAxes[axis]).toBeCloseTo(loved.reduce((sum, c) => sum + c.mood!.axes[axis], 0) / 5, 6);
    expect((await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).lovedAxes).toEqual(lovedAxes);
  });

  it('shows the facts of the card: four axes, directors, critic score and awards', async () => {
    const { items } = await read(await handleRecommend(rt, post('/recommend', { moodId: 'cozy' })));
    for (const { film } of items) {
      expect(Object.keys(film.look)).toEqual([...AXES]);
      expect(film.directors.length).toBeLessThanOrEqual(2);
      expect(film).toMatchObject({ criticScore: null, awardWins: 0 });
    }
    expect(items.some((i: { film: { directors: string[] } }) => i.film.directors.length > 0)).toBe(true);
  });

  it('gives a new card a line none of the staying cards has, and refuses an unknown key', async () => {
    const first = await read(await handleRecommend(rt, post('/recommend', { moodId: 'cozy' })));
    const taken = first.items.slice(1).map((i: { film: { id: string }; whyKey: string }) => ({ filmId: i.film.id, key: i.whyKey }));
    const exclude = first.items.map((i: { film: { id: string } }) => i.film.id);
    const res = await read(await handleRecommend(rt, post('/recommend', { moodId: 'cozy', k: 1, exclude, taken })));
    expect(res.items).toHaveLength(1);
    expect(taken.map((l: { key: string }) => l.key)).not.toContain(res.items[0].whyKey);
    const [log] = await h.db.select().from(recommendationLog).where(eq(recommendationLog.id, res.requestId));
    expect(log!.request).not.toHaveProperty('taken');
    expect(JSON.stringify(log!.request)).not.toContain(taken[0].key);
    for (const key of ['director:Q1', 'feel:tone-low', 'about:birth_year', 'loved:Q1; x']) {
      expect((await handleRecommend(rt, post('/recommend', { moodId: 'cozy', taken: [{ filmId: 'Q1', key }] }))).status, key).toBe(400);
    }
  });

  it('says how many picks fit a mood with kids, and labels the picks that fit a close mood', async () => {
    const { items, understood } = await read(await handleRecommend(rt, post('/recommend', { moodId: 'funny', company: 'kids' })));
    expect(understood.kidsFill).toEqual({ fit: 1, moods: ['cozy'] });
    const close = t.reasons.closeMood(t.moods.cozy.label);
    expect(items.slice(understood.kidsFill.fit).every((i: { why: string; reasons: string[] }) => i.reasons.includes(close) && !i.why.includes(close) && !i.why.includes('as you asked'))).toBe(true);
    expect(items[0].reasons).not.toContain(close);
    expect((await read(await handleRecommend(rt, post('/recommend', { moodId: 'funny' })))).understood).not.toHaveProperty('kidsFill');
  });

  it('leaves the era line out of what the optional LLM sees and rewords, and never sends a pick whose card line holds it', async () => {
    const calls: string[] = [];
    const llm: Llm = { model: 'stub', stats: { calls: 0, fallbacks: 0 }, callTool: async (call) => (calls.push(call.user), null) };
    const withLlm = await createRuntime({ db: h.db, source: rt.source, cookieSecret: SECRET, loadEmbedder: async () => stubEmbedder, llm });
    const eraLine = t.reasons.eraFit;
    let seen = 0;
    let led = 0;
    for (const birthYear of [1950, 1960, 1975, 1990, 2010]) {
      const cookie = cookieOf(await handleProfile(withLlm, get('/profile')))!;
      await handleProfilePatch(withLlm, patch({ birthYear }, cookie));
      for (const moodId of ['cozy', 'moving', 'epic', 'funny', 'tense', 'calm_beautiful']) {
        const before = calls.length;
        const { items } = await read(await handleRecommend(withLlm, post('/recommend', { moodId }, cookie)));
        seen += items.filter((i: { reasons: string[] }) => i.reasons.includes(eraLine)).length;
        const eraLed = items.filter((i: { why: string }) => i.why.includes(eraLine)).map((i: { film: { id: string } }) => i.film.id);
        led += eraLed.length;
        for (const user of calls.slice(before)) for (const p of JSON.parse(user) as Array<{ filmId: string }>) expect(eraLed).not.toContain(p.filmId);
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(led).toBeGreaterThan(0);
    expect(calls.length).toBeGreaterThan(0);
    for (const user of calls) expect(user).not.toContain(eraLine);
  });

  it('deletes the year with the profile', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    await handleProfilePatch(rt, patch({ birthYear: 1990 }, cookie));
    const id = decodeURIComponent(cookie.split('=')[1]!).split('.')[0]!;
    await handleProfileDelete(rt, new Request(`${BASE}/profile`, { method: 'DELETE', headers: { cookie } }));
    expect(await h.db.select().from(profile).where(eq(profile.id, id))).toEqual([]);
  });
});

describe('"About you" answers', () => {
  const answers = { watchWith: ['kids'], lovedGenres: ['animation', 'comedy'], neverGenres: ['horror'], eras: ['2010s_now'], intensity: 'gentle' };
  const fresh = async () => cookieOf(await handleProfile(rt, get('/profile')))!;
  const aboutOf = async (cookie: string) => (await read(await handleProfile(rt, get('/profile', cookie)))).about;

  it('stores the answers normalised, shows them on the profile and onboarding, and answers only the summary', async () => {
    const cookie = await fresh();
    expect(await aboutOf(cookie)).toBeNull();
    const saved = await handleProfilePatch(rt, patch({ about: { ...answers, watchWith: ['kids', 'alone'], eras: ['2010s_now', 'classics'] } }, cookie));
    expect(saved.status).toBe(200);
    expect(await read(saved)).toEqual({ marked: 0, tasteFilms: 0, liked: 0, minMarks: 10 });
    const normalised = { ...answers, watchWith: ['alone', 'kids'], eras: ['classics', '2010s_now'] };
    expect(await aboutOf(cookie)).toEqual(normalised);
    expect((await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).about).toEqual(normalised);
  });

  it('writes the year and the answers together, removes the answers alone, and stores empty answers as none', async () => {
    const cookie = await fresh();
    await handleProfilePatch(rt, patch({ birthYear: 1990, about: answers }, cookie));
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ birthYear: 1990, about: answers });
    await handleProfilePatch(rt, patch({ about: null }, cookie));
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ birthYear: 1990, about: null });
    await handleProfilePatch(rt, patch({ about: answers }, cookie));
    await handleProfilePatch(rt, patch({ birthYear: null }, cookie));
    expect(await read(await handleProfile(rt, get('/profile', cookie)))).toMatchObject({ birthYear: null, about: answers });
    await handleProfilePatch(rt, patch({ about: { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null } }, cookie));
    expect(await aboutOf(cookie)).toBeNull();
    const id = decodeURIComponent(cookie.split('=')[1]!).split('.')[0]!;
    expect((await h.db.select({ about: profile.about }).from(profile).where(eq(profile.id, id)))[0]!.about).toBeNull();
  });

  it('shows the kids line on picks the kids lean brought in, and keeps it from the optional LLM', async () => {
    const calls: string[] = [];
    const llm: Llm = { model: 'stub', stats: { calls: 0, fallbacks: 0 }, callTool: async (call) => (calls.push(call.user), null) };
    const withLlm = await createRuntime({ db: h.db, source: rt.source, cookieSecret: SECRET, loadEmbedder: async () => stubEmbedder, llm });
    const cookie = cookieOf(await handleProfile(withLlm, get('/profile')))!;
    await handleProfilePatch(withLlm, patch({ about: { watchWith: ['alone', 'kids'], lovedGenres: [], neverGenres: [], eras: [], intensity: null } }, cookie));
    let seen = 0;
    for (const moodId of MOOD_IDS) {
      const { items } = await read(await handleRecommend(withLlm, post('/recommend', { moodId, k: 10 }, cookie)));
      seen += items.filter((i: { reasons: string[] }) => i.reasons.includes(t.reasons.withKids)).length;
    }
    expect(seen).toBeGreaterThan(0);
    expect(calls.length).toBeGreaterThan(0);
    for (const user of calls) expect(user).not.toContain(t.reasons.withKids);
  });

  it('presets the company from a single answer when the request names none, and lets a named company win for that request', async () => {
    const cookie = await fresh();
    const ask = async (body: object) => read(await handleRecommend(rt, post('/recommend', body, cookie)));
    await handleProfilePatch(rt, patch({ about: { watchWith: ['kids'], lovedGenres: [], neverGenres: [], eras: [], intensity: null } }, cookie));
    const preset = await ask({ moodId: 'cozy' });
    expect(preset.understood.company).toBe('kids');
    expect(preset.items.length).toBeGreaterThan(0);
    for (const i of preset.items as Array<{ film: { id: string }; reasons: string[] }>) {
      expect(familyFilm(fixtureTaggedCandidates.find((c) => c.id === i.film.id)!)).toBe(true);
      expect(i.reasons).not.toContain(t.reasons.withKids);
    }
    const [log] = await h.db.select().from(recommendationLog).where(eq(recommendationLog.id, preset.requestId));
    expect(log!.request).not.toHaveProperty('company');
    for (const moodId of ['cozy', 'moving', 'epic', 'funny']) {
      const solo = await ask({ moodId, company: 'solo' });
      expect(solo.understood.company).toBe('solo');
      for (const i of solo.items as Array<{ reasons: string[] }>) expect(i.reasons).not.toContain(t.reasons.withKids);
    }
    await handleProfilePatch(rt, patch({ about: { watchWith: ['partner'], lovedGenres: [], neverGenres: [], eras: [], intensity: null } }, cookie));
    expect((await ask({ moodId: 'cozy' })).understood.company).toBe('couple');
    expect((await ask({ text: 'something cozy with the kids' })).understood.company).toBe('kids');
    await handleProfilePatch(rt, patch({ about: { watchWith: ['partner', 'kids'], lovedGenres: [], neverGenres: [], eras: [], intensity: null } }, cookie));
    expect((await ask({ moodId: 'cozy' })).understood.company).toBe('solo');
    expect((await read(await handleRecommend(rt, post('/recommend', { moodId: 'cozy' })))).understood.company).toBe('solo');
  });

  it('leaves the genres a typed request negates out of its picks, and says so with the never genres', async () => {
    const ask = async (body: object, cookie?: string) => read(await handleRecommend(rt, post('/recommend', body, cookie)));
    const genresOf = (r: { items: Array<{ film: { genres: string[] } }> }) => r.items.flatMap((i) => i.film.genres);
    const funny = await ask({ text: 'something funny, not a romcom, under 100 minutes' });
    expect(funny.understood).toMatchObject({ genres: ['comedy'], without: ['romance'], maxRuntimeMin: 100 });
    expect(funny.items.length).toBeGreaterThan(0);
    expect(genresOf(funny)).not.toContain('romance');
    const thriller = await ask({ text: 'a thriller, no horror' });
    // "Not scary" already says horror: the without list does not repeat it.
    expect(thriller.understood).toMatchObject({ genres: ['thriller'], applied: ['not_scary'] });
    expect(thriller.understood).not.toHaveProperty('without');
    expect(genresOf(thriller)).not.toContain('horror');
    const comedy = await ask({ text: 'not a comedy' });
    expect(comedy.understood).toMatchObject({ without: ['comedy'] });
    expect(comedy.understood).not.toHaveProperty('dropped');
    expect(genresOf(comedy)).not.toContain('comedy');
    const cookie = await fresh();
    await handleProfilePatch(rt, patch({ about: { watchWith: [], lovedGenres: [], neverGenres: ['horror'], eras: [], intensity: null } }, cookie));
    expect((await ask({ text: 'not a western' }, cookie)).understood.without).toEqual(['horror', 'western']);
  });

  it('says which never genres and which ceiling apply to a request, and none that the request lifts', async () => {
    const cookie = await fresh();
    await handleProfilePatch(rt, patch({ about: { watchWith: [], lovedGenres: [], neverGenres: ['horror'], eras: [], intensity: 'gentle' } }, cookie));
    const ask = async (body: unknown) => (await read(await handleRecommend(rt, post('/recommend', body, cookie)))).understood;
    expect(await ask({ moodId: 'cozy' })).toMatchObject({ without: ['horror'], ceiling: 'gentle' });
    const named = await ask({ text: 'a horror film' });
    expect(named).not.toHaveProperty('without');
    expect(named).not.toHaveProperty('ceiling');
    const seeded = await ask({ seed: { filmId: byTitle('Die Hard') } });
    expect(seeded).toMatchObject({ without: ['horror'] });
    expect(seeded).not.toHaveProperty('ceiling');
    expect(await ask({ seed: { filmId: byTitle('The Shining') } })).not.toHaveProperty('without');
    const anyone = await read(await handleRecommend(rt, post('/recommend', { moodId: 'cozy' })));
    expect(anyone.understood).not.toHaveProperty('without');
    expect(anyone.understood).not.toHaveProperty('ceiling');
  });

  describe('the Taste grid', () => {
    const film = (id: string) => fixtureTaggedCandidates.find((c) => c.id === id)!;
    const grid = async (about: unknown, birthYear?: number) => {
      const cookie = await fresh();
      await handleProfilePatch(rt, patch({ about, ...(birthYear ? { birthYear } : {}) }, cookie));
      return { cookie, ids: (await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).films.map((f: { id: string }) => f.id) as string[] };
    };
    const none = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
    const today = async () => (await grid(null)).ids;

    it('starts with the loved genre, as many as the catalog holds, then today\'s order', async () => {
      const comedies = fixtureTaggedCandidates.filter((c) => c.genres.includes('comedy')).length;
      const { ids } = await grid({ ...none, lovedGenres: ['comedy'] });
      expect(ids).toHaveLength(30);
      expect(ids.slice(0, comedies).every((id) => film(id).genres.includes('comedy'))).toBe(true);
      const rest = (await today()).filter((id) => !film(id).genres.includes('comedy'));
      const k = Math.min(30 - comedies, rest.length);
      expect(ids.slice(comedies, comedies + k)).toEqual(rest.slice(0, k));
    });

    it('starts with films that have both a loved genre and a liked era', async () => {
      const { ids } = await grid({ ...none, lovedGenres: ['drama'], eras: ['1990s_2000s'] });
      const both = fixtureTaggedCandidates.filter((c) => c.genres.includes('drama') && c.year! >= 1990 && c.year! <= 2009).length;
      expect(both).toBeGreaterThan(0);
      for (const id of ids.slice(0, both)) {
        expect(film(id).genres).toContain('drama');
        expect(film(id).year).toBeGreaterThanOrEqual(1990);
        expect(film(id).year).toBeLessThanOrEqual(2009);
      }
    });

    it('leaves never-genre films out, except films the viewer rated', async () => {
      const { cookie, ids } = await grid({ ...none, neverGenres: ['drama'] });
      expect(ids.length).toBeGreaterThan(0);
      expect(ids.some((id) => film(id).genres.includes('drama'))).toBe(false);
      const rated = fixtureTaggedCandidates.find((c) => c.genres.includes('drama'))!.id;
      await handleReactionPost(rt, post('/reactions', { filmId: rated, kind: 'love' }, cookie));
      const after = (await read(await handleOnboardingGet(rt, get('/onboarding', cookie)))).films.map((f: { id: string }) => f.id);
      expect(after.filter((id: string) => film(id).genres.includes('drama'))).toEqual([rated]);
    });

    it("keeps a child's grid to films that pass the child rule at their age", async () => {
      const year = new Date().getUTCFullYear();
      const { ids } = await grid({ ...none, lovedGenres: ['crime'] }, year - 9);
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) expect(childOk(film(id), ageFloor(year - 9, year))).toBe(true);
    });

    it("gives today's grid to answers with no genre or era", async () => {
      expect((await grid({ ...none, watchWith: ['kids'], intensity: 'gentle' })).ids).toEqual(await today());
    });

    it('offers no pack for a never genre', async () => {
      const { cookie } = await grid({ ...none, neverGenres: ['thriller'] });
      const res = await handleOnboardingGet(rt, get('/onboarding?pack=thriller', cookie));
      expect(res.status).toBe(404);
      expect((await read(res)).error.code).toBe('no_pack');
      const { themes } = await read(await handleOnboardingGet(rt, get('/onboarding', cookie)));
      expect(themes.map((th: { id: string }) => th.id)).not.toContain('thriller');
    });
  });

  it('refuses each invalid answer with the path of the field', async () => {
    const cookie = await fresh();
    const cases: Array<[unknown, string, string?]> = [
      [{}, '', 'expected birthYear or about'],
      [{ about: { ...answers, neverGenres: [], lovedGenres: ['action', 'comedy', 'drama', 'horror', 'crime', 'fantasy'] } }, 'about.lovedGenres', 'at most 5 genres'],
      [{ about: { ...answers, lovedGenres: ['western'] } }, 'about.lovedGenres.0'],
      [{ about: { ...answers, neverGenres: ['western'] } }, 'about.neverGenres.0'],
      [{ about: { ...answers, watchWith: ['grandparents'] } }, 'about.watchWith.0'],
      [{ about: { ...answers, eras: ['1950s'] } }, 'about.eras.0'],
      [{ about: { ...answers, eras: ['classics', 'classics'] } }, 'about.eras', 'each value once'],
      [{ about: { ...answers, lovedGenres: ['horror'] } }, 'about.neverGenres', 'a genre cannot be in both lists'],
      [{ about: { ...answers, intensity: 'extreme' } }, 'about.intensity'],
      [{ about: { ...answers, extra: true } }, 'about'],
      [{ about: { ...answers, intensity: undefined } }, 'about.intensity'],
    ];
    for (const [body, path, message] of cases) {
      const res = await handleProfilePatch(rt, patch(body, cookie));
      expect(res.status).toBe(400);
      const { error } = await read(res);
      expect(error.code).toBe('invalid_request');
      expect(error.issues).toContainEqual(message ? { path, message } : expect.objectContaining({ path }));
    }
    expect(await aboutOf(cookie)).toBeNull();
  });
});

const seriesId = (title: string) => readFixtureSeries().find((s) => s.title === title)!.id;
const put = (body: unknown, cookie?: string) => new Request(`${BASE}/series/watch`, { method: 'PUT', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const del = (body: unknown, cookie?: string) => new Request(`${BASE}/series/watch`, { method: 'DELETE', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

describe('series', () => {
  it('marks a series in full or by seasons, keeps the progress on a rating, and un-marks it', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    const bb = seriesId('Breaking Bad');
    // Breaking Bad: 5 seasons, 62 episodes, no runtime in Wikidata (45 min by default).
    expect(await read(await handleSeriesWatchPut(rt, put({ seriesId: bb, seasonsSeen: 2 }, cookie)))).toEqual({ seriesId: bb, seasonsSeen: 2, full: false, rating: null, episodesSeen: 25, minutes: 25 * 45, estimated: true });
    expect(await read(await handleSeriesWatchPut(rt, put({ seriesId: bb, rating: 9 }, cookie)))).toMatchObject({ seasonsSeen: 2, rating: 9 });
    // A number of seasons at or above the count is stored as seen in full.
    expect(await read(await handleSeriesWatchPut(rt, put({ seriesId: bb, seasonsSeen: 5 }, cookie)))).toMatchObject({ seasonsSeen: null, full: true, rating: 9, episodesSeen: 62, minutes: 62 * 45 });
    expect(await read(await handleSeriesWatchPut(rt, put({ seriesId: bb, rating: null }, cookie)))).toMatchObject({ full: true, rating: null });

    const search = (await read(await handleTitleSearch(rt, get('/search?q=breaking bad', cookie)))).results;
    expect(search[0]).toMatchObject({ kind: 'series', match: 'exact', series: { id: bb, seasons: 5, episodes: 62, runtimeEstimated: true }, state: { seen: 'full', seasonsSeen: null, rating: null } });

    expect(await read(await handleSeriesWatchDelete(rt, del({ seriesId: bb }, cookie)))).toEqual({ removed: true });
    expect(await read(await handleSeriesWatchDelete(rt, del({ seriesId: bb }, cookie)))).toEqual({ removed: false });
    expect((await read(await handleLists(rt, get('/profile/lists', cookie)))).series).toEqual([]);
  });

  it('marks a series seen in full when a rating comes first', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    const id = seriesId('Friends');
    expect(await read(await handleSeriesWatchPut(rt, put({ seriesId: id, rating: 7 }, cookie)))).toMatchObject({ seasonsSeen: null, full: true, rating: 7 });
    const lists = await read(await handleLists(rt, get('/profile/lists', cookie)));
    expect(lists.series).toEqual([expect.objectContaining({ series: expect.objectContaining({ id, title: 'Friends' }), full: true, seasonsSeen: null, rating: 7 })]);
  });

  it('refuses a number of seasons when the season count is unknown, an unknown series and a bad body', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    const unknownSeasons = readFixtureSeries().find((s) => s.seasons == null && !s.classes.includes('Q1259759'))!;
    const noSeasons = await handleSeriesWatchPut(rt, put({ seriesId: unknownSeasons.id, seasonsSeen: 2 }, cookie));
    expect(noSeasons.status).toBe(400);
    expect((await read(noSeasons)).error.code).toBe('invalid_request');
    expect((await handleSeriesWatchPut(rt, put({ seriesId: unknownSeasons.id, seasonsSeen: 'full' }, cookie))).status).toBe(200);
    const unknown = await handleSeriesWatchPut(rt, put({ seriesId: 'Q999999999', seasonsSeen: 'full' }, cookie));
    expect(unknown.status).toBe(400);
    expect((await read(unknown)).error.code).toBe('unknown_series');
    for (const body of ['{', { seriesId: 'x' }, { seriesId: seriesId('Friends'), seasonsSeen: 0 }, { seriesId: seriesId('Friends'), rating: 11 }, { seriesId: seriesId('Friends'), extra: 1 }]) {
      expect((await handleSeriesWatchPut(rt, put(body, cookie))).status).toBe(400);
    }
  });

  it('deletes the watch rows with the profile', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    await handleSeriesWatchPut(rt, put({ seriesId: seriesId('Friends'), seasonsSeen: 'full' }, cookie));
    const count = async () => (await h.db.execute<{ n: number }>(sql`select count(*)::int as n from tv_series_watch`)).rows[0]!.n;
    const before = await count();
    await handleProfileDelete(rt, new Request(`${BASE}/profile`, { method: 'DELETE', headers: { cookie } }));
    expect(await count()).toBe(before - 1);
  });

  it('splits the stats time into films and series', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    await handleReactionPost(rt, post('/reactions', { filmId: byTitle('Memento'), kind: 'seen' }, cookie));
    await handleSeriesWatchPut(rt, put({ seriesId: seriesId('Breaking Bad'), seasonsSeen: 'full', rating: 9 }, cookie));
    const stats = await read(await handleStats(rt, get('/stats', cookie)));
    expect(stats.seen).toEqual({ films: 1, series: 1, episodes: 62 });
    expect(stats.time).toMatchObject({ filmMinutes: 113, seriesMinutes: 62 * 45, totalMinutes: 113 + 62 * 45, estimated: true });
    expect(stats).toMatchObject({ rated: 2, levels: { films: { loved: 0, ok: 1, notForMe: 0 }, series: { loved: 1, ok: 0, notForMe: 0 } } });
  });

  it('keeps series out of the film pickers and out of the picks', async () => {
    const seriesIds = new Set(readFixtureSeries().map((s) => s.id));
    for (const q of ['breaking bad', 'friends', 'the', 'office']) {
      for (const f of (await read(await handleSearch(rt, get(`/films/search?q=${encodeURIComponent(q)}`)))).films) expect(seriesIds.has(f.id)).toBe(false);
    }
    for (const body of [{ moodId: 'cozy', company: 'solo' }, { moodId: 'tense', company: 'solo' }, { moodId: 'funny' }]) {
      const picks = await read(await handleRecommend(rt, post('/recommend', body)));
      expect(picks.items).toHaveLength(5);
      for (const item of picks.items) expect(seriesIds.has(item.film.id)).toBe(false);
    }
  });
});

describe('the release lists', () => {
  beforeAll(async () => {
    await loadFixtureReleases(h.db, requestDay());
  });

  it('answers everybody the same, without a cookie, a profile or TMDB data', async () => {
    const cookie = cookieOf(await handleProfile(rt, get('/profile')))!;
    const profiles = () => h.db.select({ id: profile.id, lastSeenAt: profile.lastSeenAt }).from(profile).orderBy(profile.id);
    const before = await profiles();
    for (const window of ['now', 'soon']) {
      const bodies = [];
      for (const req of [get(`/fresh?window=${window}`), get(`/fresh?window=${window}`, cookie)]) {
        const res = await handleFresh(rt, req);
        expect(res.status).toBe(200);
        expect(res.headers.get('set-cookie')).toBeNull();
        expect(res.headers.get('cache-control')).toBe('public, max-age=300');
        expect(res.headers.get('content-type')).toBe('application/json');
        bodies.push(await res.text());
      }
      expect(bodies[0]).toBe(bodies[1]);
      expect(bodies[0]).not.toMatch(/tmdb/i);
      expect(JSON.parse(bodies[0]!).items.length).toBeGreaterThanOrEqual(6);
    }
    expect(await profiles()).toEqual(before);
  });

  it('answers 304 to the ETag of an unchanged body', async () => {
    const etag = (await handleFresh(rt, get('/fresh?window=now'))).headers.get('etag')!;
    const again = (tag: string) => handleFresh(rt, new Request(`${BASE}/fresh?window=now`, { headers: { 'if-none-match': tag } }));
    for (const tag of [etag, `W/${etag}`, `"other", ${etag}`]) {
      const res = await again(tag);
      expect(res.status).toBe(304);
      expect(res.headers.get('etag')).toBe(etag);
      expect(await res.text()).toBe('');
    }
    expect((await again('"other"')).status).toBe(200);
  });

  it('has an audience for families and for teens', async () => {
    const titles = async (query: string) => (await read(await handleFresh(rt, get(`/fresh?${query}`)))).items.map((i: { title: string }) => i.title);
    expect(await titles('window=now&audience=family')).toEqual(['Paddington 2']);
    expect(await titles('window=now&audience=teen')).toEqual(['Arrival', 'Paddington 2', 'Perfect Days']);
    expect(await titles('window=soon&audience=teen')).toEqual([]);
  });

  it('answers 400 to an unknown query', async () => {
    for (const query of ['', 'window=later', 'window=now&audience=adult', 'window=now&audiance=family']) {
      const res = await handleFresh(rt, get(`/fresh?${query}`));
      expect(res.status).toBe(400);
      expect((await read(res)).error.code).toBe('invalid_request');
    }
    for (const query of ['', 'window=later', 'window=now&company=crowd', 'window=now&order=date', 'window=soon&order=taste']) {
      const res = await handleProfileFresh(rt, get(`/profile/fresh?${query}`));
      expect(res.status).toBe(400);
      expect(res.headers.get('set-cookie')).toBeNull();
    }
  });
});
