import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { profile, profileTaste, reaction, recommendationLog } from '../../db/schema.ts';
import { byTitle, fixtureVector } from '../../engine/__tests__/fixture-source.ts';
import { dot } from '../../engine/vector.ts';
import { handleLists, handleOnboardingPost, handleProfile, handleProfileDelete, handleReactionDelete, handleReactionPost, handleRecommend } from '../api.ts';
import { createPgSource, parseVector } from '../candidates.ts';
import { titleStates } from '../reactions.ts';
import { createRuntime, type Runtime } from '../runtime.ts';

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

let h: DbHandle;
let rt: Runtime;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stubEmbedder });
}, 60_000);
afterAll(async () => {
  await h.close();
});

const BASE = 'http://localhost/api/v1';
const send = (method: string, path: string, body: unknown, cookie?: string) =>
  new Request(`${BASE}${path}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const get = (path: string, cookie: string) => new Request(`${BASE}${path}`, { headers: { cookie } });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (res: Response): Promise<any> => res.json();
const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0]!;
const profileIdOf = (cookie: string) => decodeURIComponent(cookie.split('=')[1]!).split('.')[0]!;

/** A fresh profile with its cookie, and the first pick list for `body`. */
async function start(body: object = { moodId: 'tense' }) {
  const res = await handleRecommend(rt, send('POST', '/recommend', body));
  return { cookie: cookieOf(res), picks: await read(res) };
}
const ids = (picks: { items: Array<{ film: { id: string } }> }) => picks.items.map((i) => i.film.id);
const react = (cookie: string, body: object) => handleReactionPost(rt, send('POST', '/reactions', body, cookie));
const recommendAgain = async (cookie: string, body: object = { moodId: 'tense' }) => read(await handleRecommend(rt, send('POST', '/recommend', body, cookie)));

describe('reactions', () => {
  it('hides a film from the next list, and unhiding brings it back', async () => {
    const { cookie, picks } = await start();
    const hidden = ids(picks)[0]!;
    const res = await react(cookie, { filmId: hidden, kind: 'hide', requestId: picks.requestId });
    expect(res.status).toBe(200);
    expect(ids(await recommendAgain(cookie))).not.toContain(hidden);

    const lists = await read(await handleLists(rt, get('/profile/lists', cookie)));
    expect(lists.hidden.map((e: { film: { id: string } }) => e.film.id)).toEqual([hidden]);

    await handleReactionDelete(rt, send('DELETE', '/reactions', { filmId: hidden, list: 'hidden' }, cookie));
    expect(ids(await recommendAgain(cookie))).toEqual(ids(picks));
  });

  it('moves the stored taste vector toward a loved film', async () => {
    const { cookie } = await start();
    const pid = profileIdOf(cookie);
    const taste = async () => {
      const [row] = await h.db.select({ v: sql<string>`${profileTaste.taste}::text` }).from(profileTaste).where(eq(profileTaste.profileId, pid));
      return parseVector(row!.v);
    };
    await react(cookie, { filmId: byTitle('Arrival'), kind: 'love' });
    const before = dot(await taste(), fixtureVector(byTitle('Paddington 2')));
    await react(cookie, { filmId: byTitle('Paddington 2'), kind: 'love' });
    expect(dot(await taste(), fixtureVector(byTitle('Paddington 2')))).toBeGreaterThan(before);
    const [stored] = await h.db.select().from(profileTaste).where(eq(profileTaste.profileId, pid));
    expect(stored!.nRated).toBe(2);
  });

  it('applies the "not this" penalty to the next list', async () => {
    const { cookie, picks } = await start();
    const first = ids(picks)[0]!;
    await react(cookie, { filmId: first, kind: 'not_this' });
    const next = ids(await recommendAgain(cookie));
    expect(next[0]).not.toBe(first);
  });

  it('keeps watchlist and history with ratings; the latest rating wins and removal works', async () => {
    const { cookie } = await start();
    const listed = byTitle('Sicario');
    const seen = byTitle('Prisoners');
    await react(cookie, { filmId: listed, kind: 'watchlist' });
    await react(cookie, { filmId: seen, kind: 'seen', rating: 6 });
    await react(cookie, { filmId: seen, kind: 'seen', rating: 9 });
    let lists = await read(await handleLists(rt, get('/profile/lists', cookie)));
    expect(lists.watchlist.map((e: { film: { id: string } }) => e.film.id)).toEqual([listed]);
    expect(lists.history).toEqual([expect.objectContaining({ film: expect.objectContaining({ id: seen }), kind: 'love', rating: 9 })]);
    expect(ids(await recommendAgain(cookie, { moodId: 'tense', k: 10 }))).not.toContain(seen);

    await handleReactionDelete(rt, send('DELETE', '/reactions', { filmId: listed, list: 'watchlist' }, cookie));
    await handleReactionDelete(rt, send('DELETE', '/reactions', { filmId: seen, list: 'history' }, cookie));
    lists = await read(await handleLists(rt, get('/profile/lists', cookie)));
    expect(lists.watchlist).toEqual([]);
    expect(lists.history).toEqual([]);
  });

  it('keeps a film rated 8 or more loved, and a lower rating makes it plain seen', async () => {
    const { cookie } = await start();
    const film = byTitle('Arrival');
    const history = async () => (await read(await handleLists(rt, get('/profile/lists', cookie)))).history;
    await handleOnboardingPost(rt, send('POST', '/onboarding', { marks: [{ filmId: film, kind: 'love' }] }, cookie));
    await react(cookie, { filmId: film, kind: 'seen', rating: 9 });
    expect(await history()).toEqual([expect.objectContaining({ kind: 'love', rating: 9 })]);
    await react(cookie, { filmId: film, kind: 'seen', rating: 6 });
    expect(await history()).toEqual([expect.objectContaining({ kind: 'seen', rating: 6 })]);
    await react(cookie, { filmId: film, kind: 'seen', rating: 8 });
    expect(await history()).toEqual([expect.objectContaining({ kind: 'love', rating: 8 })]);
    const summary = await read(await handleProfile(rt, get('/profile', cookie)));
    expect(summary.liked).toBe(1);
  });

  it('puts onboarding loves into the history', async () => {
    const { cookie } = await start();
    await handleOnboardingPost(rt, send('POST', '/onboarding', { marks: [{ filmId: byTitle('Arrival'), kind: 'love' }] }, cookie));
    const lists = await read(await handleLists(rt, get('/profile/lists', cookie)));
    expect(lists.history).toEqual([expect.objectContaining({ kind: 'love', rating: null })]);
  });

  it('clears a rating and shows the mark the film had before it was rated', async () => {
    const { cookie } = await start();
    const pid = profileIdOf(cookie);
    const [listed, hidden] = [byTitle('Arrival'), byTitle('Primer')];
    await react(cookie, { filmId: listed, kind: 'watchlist' });
    await react(cookie, { filmId: listed, kind: 'love' });
    await react(cookie, { filmId: hidden, kind: 'hide' });
    await react(cookie, { filmId: hidden, kind: 'seen' });
    for (const filmId of [listed, hidden]) await handleReactionDelete(rt, send('DELETE', '/reactions', { filmId, list: 'history' }, cookie));
    const states = await titleStates(h.db, pid, [listed, hidden]);
    expect(states.get(listed)).toMatchObject({ onList: true, seen: false });
    expect(states.get(hidden)).toMatchObject({ onList: false, seen: false });
    expect((await read(await handleLists(rt, get('/profile/lists', cookie)))).hidden).toEqual([expect.objectContaining({ film: expect.objectContaining({ id: hidden }) })]);
  });

  it('keeps the card line of a film saved from a pick, through a rating and a removal', async () => {
    const { cookie, picks } = await start();
    const pick = picks.items[0];
    const saved = async () => (await read(await handleLists(rt, get('/profile/lists', cookie)))).watchlist;
    const save = { filmId: pick.film.id, kind: 'watchlist', requestId: picks.requestId };
    const line = { requestId: picks.requestId, why: pick.why, ...(pick.whyTitle && { whyTitle: pick.whyTitle }) };
    await react(cookie, save);
    expect(await saved()).toEqual([expect.objectContaining(line)]);
    // A rating moves it to History; clearing the rating brings it back with its line.
    await react(cookie, { filmId: pick.film.id, kind: 'love' });
    expect(await saved()).toEqual([]);
    await handleReactionDelete(rt, send('DELETE', '/reactions', { filmId: pick.film.id, list: 'history' }, cookie));
    expect(await saved()).toEqual([expect.objectContaining(line)]);
    // The undo of a removal sends the same request again.
    await handleReactionDelete(rt, send('DELETE', '/reactions', { filmId: pick.film.id, list: 'watchlist' }, cookie));
    await react(cookie, save);
    expect(await saved()).toEqual([expect.objectContaining(line)]);
  });

  it('gives no line to a film saved outside the picks, or with the request of another profile', async () => {
    const { cookie } = await start();
    const other = await start();
    await react(cookie, { filmId: byTitle('Arrival'), kind: 'watchlist' });
    await react(cookie, { filmId: ids(other.picks)[0], kind: 'watchlist', requestId: other.picks.requestId });
    const { watchlist } = await read(await handleLists(rt, get('/profile/lists', cookie)));
    expect(watchlist).toHaveLength(2);
    for (const e of watchlist) expect(e).not.toHaveProperty('why');
  });

  it('rejects unknown films, bad kinds and a rating on anything but "seen"', async () => {
    const { cookie } = await start();
    for (const body of [{ filmId: 'Q1', kind: 'hide' }, { filmId: byTitle('Arrival'), kind: 'adore' }, { filmId: byTitle('Arrival'), kind: 'hide', rating: 5 }, { filmId: byTitle('Arrival'), kind: 'seen', rating: 11 }]) {
      const res = await react(cookie, body);
      expect(res.status).toBe(400);
    }
  });

  it('resets the profile: reactions and taste are gone and the cookie is cleared', async () => {
    const { cookie } = await start();
    const pid = profileIdOf(cookie);
    await react(cookie, { filmId: byTitle('Arrival'), kind: 'love' });
    await recommendAgain(cookie, { text: 'a tense night in' });
    expect((await h.db.select().from(recommendationLog).where(eq(recommendationLog.profileId, pid))).length).toBeGreaterThan(0);
    const res = await handleProfileDelete(rt, new Request(`${BASE}/profile`, { method: 'DELETE', headers: { cookie } }));
    expect(await read(res)).toEqual({ reset: true });
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    expect(await h.db.select().from(profile).where(eq(profile.id, pid))).toEqual([]);
    expect(await h.db.select().from(reaction).where(eq(reaction.profileId, pid))).toEqual([]);
    expect(await h.db.select().from(profileTaste).where(eq(profileTaste.profileId, pid))).toEqual([]);
    expect(await h.db.select().from(recommendationLog).where(sql`${recommendationLog.request}->>'text' = 'a tense night in'`)).toEqual([]);
    // The old cookie no longer names a profile: the next call starts a new one.
    const next = await handleLists(rt, get('/profile/lists', cookie));
    expect(profileIdOf(cookieOf(next))).not.toBe(pid);
  });
});
