import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { film, reaction, type ReactionKind } from '../../db/schema.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { listProfiles } from '../admin/profiles.ts';
import { handleBadges, handleLists, handleProfile, handleReactionDelete, handleReactionPost, handleTitleSearch } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import { filmMarks } from '../film-marks.ts';
import { loadProfile } from '../profile.ts';
import { RATED_KINDS } from '../rating.ts';
import { profileMarks } from '../reactions.ts';
import { loadStats } from '../stats.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { newProfile, profileIdOf } from './profiles.ts';

let h: DbHandle;
let rt: Runtime;
beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: () => Promise.reject(new Error('no request here reads text')) });
}, 60_000);
afterAll(() => h.close());

const [ARRIVAL, PRIMER, SICARIO] = [byTitle('Arrival'), byTitle('Primer'), byTitle('Sicario')];
const request = (method: string, path: string, cookie: string, body?: unknown) =>
  new Request(`http://localhost/api/v1${path}`, { method, headers: { 'content-type': 'application/json', cookie }, ...(body !== undefined && { body: JSON.stringify(body) }) });

/** One viewer: what the screens show of a film after each action. */
async function viewer() {
  const cookie = await newProfile(rt);
  const id = profileIdOf(cookie);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const read = async (res: Response): Promise<any> => {
    expect(res.status).toBe(200);
    return res.json();
  };
  const lists = () => handleLists(rt, request('GET', '/profile/lists', cookie)).then(read);
  return {
    id,
    cookie,
    lists,
    /** Saves a mark and gives the id of its row. */
    mark: async (filmId: string, kind: ReactionKind, extra: object = {}): Promise<number> => (await read(await handleReactionPost(rt, request('POST', '/reactions', cookie, { filmId, kind, ...extra })))).reactionId,
    undo: async (reactionId: number) => read(await handleReactionDelete(rt, request('DELETE', '/reactions', cookie, { reactionId }))),
    remove: async (filmId: string, list: string) => read(await handleReactionDelete(rt, request('DELETE', '/reactions', cookie, { filmId, list }))),
    /** On the list, the kind History shows, and what the picks read. */
    state: async (filmId: string) => {
      const [{ watchlist, history }, profile] = [await lists(), await loadProfile(rt.db, id)];
      const of = (entries: Array<{ film: { id: string }; kind: ReactionKind }>) => entries.find((e) => e.film.id === filmId);
      return { onList: !!of(watchlist), rated: of(history)?.kind ?? null, excluded: profile.excludeIds.has(filmId), liked: profile.likedIds.has(filmId) };
    },
    profile: () => handleProfile(rt, request('GET', '/profile', cookie)).then(read),
    search: (q: string) => handleTitleSearch(rt, request('GET', `/search?q=${encodeURIComponent(q)}`, cookie)).then(read),
    badges: () => handleBadges(rt, request('GET', '/badges', cookie)).then(read),
  };
}

describe('the list mark and the rating of a film', () => {
  it('a loved film that is saved is on the list and keeps its rating and its taste weight', async () => {
    const v = await viewer();
    await v.mark(ARRIVAL, 'love');
    const taste = (await loadProfile(rt.db, v.id)).taste;
    await v.mark(PRIMER, 'love');
    await v.mark(PRIMER, 'watchlist');
    const both = (await loadProfile(rt.db, v.id)).taste;
    const alone = await viewer();
    await alone.mark(ARRIVAL, 'love');
    await alone.mark(PRIMER, 'love');
    expect(await v.state(PRIMER)).toEqual({ onList: true, rated: 'love', excluded: false, liked: true });
    expect(both).toEqual((await loadProfile(rt.db, alone.id)).taste);
    expect(both).not.toEqual(taste);
    const [hit] = (await v.search('Primer')).results;
    expect(hit.state).toMatchObject({ onList: true, seen: true, seenKind: 'love' });
  });

  it('a disliked film that is saved stays out of the picks', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'dislike');
    await v.mark(PRIMER, 'watchlist');
    expect(await v.state(PRIMER)).toEqual({ onList: true, rated: 'dislike', excluded: true, liked: false });
  });

  it('a rating made after the list mark ends the list mark', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'watchlist');
    await v.mark(PRIMER, 'love');
    expect(await v.state(PRIMER)).toMatchObject({ onList: false, rated: 'love' });
  });

  it('a film saved after Hide is only on the list, also with a rating under the hide', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'love');
    await v.mark(PRIMER, 'hide');
    await v.mark(PRIMER, 'watchlist');
    expect(await v.state(PRIMER)).toEqual({ onList: true, rated: null, excluded: false, liked: false });
    expect((await v.lists()).hidden).toEqual([]);
  });
});

describe('Undo of one row', () => {
  it('of a save keeps the rating', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'love');
    await v.undo(await v.mark(PRIMER, 'watchlist'));
    expect(await v.state(PRIMER)).toMatchObject({ onList: false, rated: 'love' });
  });

  it('of a rating puts the film back on the list, with the older rating under it', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'love');
    await v.mark(PRIMER, 'watchlist');
    await v.undo(await v.mark(PRIMER, 'dislike'));
    expect(await v.state(PRIMER)).toEqual({ onList: true, rated: 'love', excluded: false, liked: true });
  });

  it('of Hide and of "Not this" keeps the marks that were there', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'dislike');
    await v.mark(PRIMER, 'watchlist');
    for (const kind of ['hide', 'not_this'] as const) await v.undo(await v.mark(PRIMER, kind));
    expect(await v.state(PRIMER)).toMatchObject({ onList: true, rated: 'dislike' });
  });

  it('with the row of another profile deletes nothing', async () => {
    const [owner, other] = [await viewer(), await viewer()];
    const row = await owner.mark(PRIMER, 'love');
    await other.undo(row);
    expect(await owner.state(PRIMER)).toMatchObject({ rated: 'love' });
  });

  it('of a cleared rating puts it under the list mark, or on top when the film was not on the list', async () => {
    const v = await viewer();
    for (const [film, keepList] of [[PRIMER, true], [SICARIO, false]] as const) {
      await v.mark(film, 'watchlist');
      await v.mark(film, 'love');
      if (keepList) await v.mark(film, 'watchlist');
      const before = await v.state(film);
      await v.remove(film, 'history');
      expect(await v.state(film)).toMatchObject({ onList: true, rated: null });
      await v.mark(film, 'love', { keepList });
      expect(await v.state(film)).toEqual(before);
      expect(before.onList).toBe(keepList);
    }
  });
});

describe('the SQL and the helper', () => {
  it('give the same marks for every short sequence of reactions', async () => {
    const kinds: ReactionKind[] = ['love', 'watchlist', 'hide'];
    const sequences = [1, 2, 3].flatMap((n) => Array.from({ length: kinds.length ** n }, (_, i) => Array.from({ length: n }, (_, d) => kinds[Math.floor(i / kinds.length ** d) % kinds.length]!)));
    const v = await viewer();
    // The same time for all rows of a film: the id breaks the tie.
    const createdAt = new Date();
    const films = (await h.db.select({ id: film.id }).from(film).limit(sequences.length)).map((f) => f.id);
    expect(films).toHaveLength(sequences.length);
    const rows = await h.db
      .insert(reaction)
      .values(sequences.flatMap((s, i) => s.map((kind) => ({ profileId: v.id, filmId: films[i]!, kind, createdAt }))))
      .returning();
    const expected = [...filmMarks(rows).values()].flatMap(({ mark, onList }) => [`${mark.filmId} ${mark.kind}`, ...(onList && mark.kind !== 'watchlist' ? [`${mark.filmId} watchlist`] : [])]);
    expect((await profileMarks(h.db, v.id)).map((r) => `${r.film_id} ${r.kind}`).sort()).toEqual(expected.sort());
  });
});

describe('every reader', () => {
  it('counts the same rated films in Stats, Admin, History and the summary', async () => {
    const v = await viewer();
    const cases: ReadonlyArray<readonly ReactionKind[]> = [
      ['love', 'watchlist'],
      ['dislike', 'watchlist'],
      ['watchlist', 'seen'],
      ['love', 'watchlist', 'dislike'],
      ['love', 'hide', 'watchlist'],
      ['love', 'watchlist', 'watchlist'],
      ['watchlist'],
      ['hide'],
    ];
    const films = ['Arrival', 'Primer', 'Sicario', 'Prisoners', 'Memento', 'Chef', 'Coco', 'Paddington 2'].map(byTitle);
    for (const [i, kinds] of cases.entries()) for (const kind of kinds) await v.mark(films[i]!, kind);
    const rated = cases.filter((k) => k !== cases[4] && k.some((x) => (RATED_KINDS as readonly ReactionKind[]).includes(x))).length;
    const lists = await v.lists();
    const admin = (await listProfiles(rt.db)).find((p) => p.id === v.id)!;
    expect(rated).toBe(5);
    expect({ history: lists.history.length, stats: (await loadStats(rt.db, v.id)).rated, admin: admin.ratings, summary: (await v.profile()).marked }).toEqual({ history: rated, stats: rated, admin: rated, summary: rated });
    expect(admin.filmMarks).toBe(cases.length);
    expect(lists.watchlist).toHaveLength(5);
  });

  it('counts a loved film that is saved toward its badges', async () => {
    const v = await viewer();
    await v.mark(ARRIVAL, 'love');
    const before = await v.badges();
    await v.mark(ARRIVAL, 'watchlist');
    expect(await v.badges()).toEqual(before);
    expect(before.some((b: { count: number }) => b.count > 0)).toBe(true);
  });
});
