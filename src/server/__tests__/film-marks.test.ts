import { eq, sql } from 'drizzle-orm';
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

let tapped = 0;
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
    /** Sends a mark and gives the whole answer. */
    send: async (filmId: string, kind: ReactionKind, extra: object = {}) => read(await handleReactionPost(rt, request('POST', '/reactions', cookie, { filmId, kind, ...extra }))),
    /** The number of rows the log holds of this viewer. */
    rows: async () => h.db.$count(reaction, eq(reaction.profileId, id)),
    /** Saves a mark and gives its tap, for the Undo. */
    mark: async (filmId: string, kind: ReactionKind, extra: object = {}): Promise<string> => {
      const tapId = `test-tap-${++tapped}`;
      await read(await handleReactionPost(rt, request('POST', '/reactions', cookie, { filmId, kind, tapId, ...extra })));
      return tapId;
    },
    undoAnswer: (tapId: string) => handleReactionDelete(rt, request('DELETE', '/reactions', cookie, { undo: tapId })),
    undo: async (tapId: string) => read(await handleReactionDelete(rt, request('DELETE', '/reactions', cookie, { undo: tapId }))),
    remove: async (filmId: string, list: string, tapId?: string) => read(await handleReactionDelete(rt, request('DELETE', '/reactions', cookie, { filmId, list, tapId }))),
    /** The rows of the log as they are stored. */
    log: () => h.db.select({ row: reaction, at: sql<string>`${reaction.createdAt}::text` }).from(reaction).where(eq(reaction.profileId, id)).orderBy(reaction.id),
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

describe('Undo of one tap', () => {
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

  it('of another profile is unknown, and deletes nothing', async () => {
    const [owner, other] = [await viewer(), await viewer()];
    const tap = await owner.mark(PRIMER, 'love');
    expect((await other.undoAnswer(tap)).status).toBe(404);
    expect(await owner.state(PRIMER)).toMatchObject({ rated: 'love' });
  });

  it.each<[string, ReactionKind[]]>([
    ['history', ['love', 'watchlist']],
    ['history', ['watchlist', 'love']],
    ['history', ['dislike', 'watched', 'love', 'watchlist']],
    ['watchlist', ['watchlist', 'love', 'watchlist']],
    ['hidden', ['dislike', 'watchlist', 'hide']],
    ['not_this', ['watchlist', 'love', 'not_this']],
  ])('of a removal from "%s" after %j puts the same rows back, once', async (list, kinds) => {
    const v = await viewer();
    for (const kind of kinds) await v.mark(PRIMER, kind);
    const [state, log, { taste }] = [await v.state(PRIMER), await v.log(), await loadProfile(rt.db, v.id)];
    await v.remove(PRIMER, list, 'removal-tap');
    expect((await v.log()).length).toBeLessThan(log.length);
    for (let i = 0; i < 2; i++) await v.undo('removal-tap');
    expect(await v.log()).toEqual(log);
    expect(await v.state(PRIMER)).toEqual(state);
    expect((await loadProfile(rt.db, v.id)).taste).toEqual(taste);
  });

  it('of a removal leaves a rating made since then on top', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'love');
    await v.remove(PRIMER, 'history', 'removal-tap');
    await v.mark(PRIMER, 'dislike');
    await v.undo('removal-tap');
    expect(await v.state(PRIMER)).toMatchObject({ rated: 'dislike' });
  });
});

describe('an Undo by its id', () => {
  it('is done once: sent again, it leaves a later change as it is', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'watchlist');
    await v.mark(PRIMER, 'love');
    await v.remove(PRIMER, 'history', 'first-clear');
    await v.undo('first-clear');
    await v.remove(PRIMER, 'history', 'second-clear');
    const state = await v.state(PRIMER);
    expect(await v.undo('first-clear')).toMatchObject({ changed: false, state: { seenKind: null, onList: true } });
    expect(await v.state(PRIMER)).toEqual(state);
  });

  it('is refused while a later removal holds its row, and works once that removal is taken back', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'seen');
    const love = await v.mark(PRIMER, 'love');
    await v.remove(PRIMER, 'history', 'the-clear');
    const refused = await v.undoAnswer(love);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: 'removed_since' } });
    await v.undo('the-clear');
    expect(await v.state(PRIMER)).toMatchObject({ rated: 'love' });
    await v.undo(love);
    expect(await v.state(PRIMER)).toMatchObject({ rated: 'seen' });
  });
});

describe('a tap sent again after its answer was lost', () => {
  it('writes one row, and its Undo leaves none', async () => {
    const v = await viewer();
    const tapId = 'lost-answer';
    const first = await v.send(PRIMER, 'love', { tapId });
    expect(await v.send(PRIMER, 'love', { tapId })).toEqual(first);
    expect(await v.rows()).toBe(1);
    await v.undo(tapId);
    expect(await v.rows()).toBe(0);
  });

  it('is the same "Seen it", not one that found a mark', async () => {
    const v = await viewer();
    await v.send(PRIMER, 'watched', { tapId: 'lost-seen' });
    expect(await v.send(PRIMER, 'watched', { tapId: 'lost-seen' })).toMatchObject({ changed: true, state: { seenKind: 'watched' } });
  });

  it('is the same removal, whose Undo puts the rating back', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'love');
    for (let i = 0; i < 2; i++) expect(await v.remove(PRIMER, 'history', 'lost-removal')).toMatchObject({ changed: true, state: { seen: false } });
    await v.undo('lost-removal');
    expect(await v.state(PRIMER)).toMatchObject({ rated: 'love' });
  });
});

describe('the answer to a write', () => {
  it('holds the marks the film has now', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'love');
    expect((await v.send(PRIMER, 'watchlist')).state).toEqual({ seen: true, rating: null, seenKind: 'love', onList: true });
    expect((await v.remove(PRIMER, 'history', 'a-removal')).state).toEqual({ seen: false, rating: null, seenKind: null, onList: true });
    expect((await v.undo('a-removal')).state).toMatchObject({ seenKind: 'love', onList: true });
    expect(await v.remove(PRIMER, 'hidden')).toMatchObject({ changed: false, state: { seenKind: 'love', onList: true } });
  });
});

describe('a film marked as seen without a rating', () => {
  it('is in History and out of the picks, and is no rated film', async () => {
    const v = await viewer();
    const before = await v.profile();
    const answer = await v.send(PRIMER, 'watched');
    expect(answer.marked).toBe(0);
    expect(await v.state(PRIMER)).toEqual({ onList: false, rated: 'watched', excluded: true, liked: false });
    expect(await v.profile()).toEqual(before);
    const stats = await loadStats(rt.db, v.id);
    expect([stats.seen.films, stats.rated]).toEqual([1, 0]);
    expect((await v.search('Primer')).results[0].state).toEqual({ seen: true, rating: null, seenKind: 'watched', onList: false });
  });

  it('takes a rating with its weight, and Undo of the rating returns to the mark', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'watched');
    const rating = await v.mark(PRIMER, 'love');
    const rated = await loadProfile(rt.db, v.id);
    expect([rated.ratedCount, rated.likedIds.has(PRIMER), rated.taste != null]).toEqual([1, true, true]);
    await v.undo(rating);
    expect(await v.state(PRIMER)).toMatchObject({ rated: 'watched', excluded: true });
    expect((await loadProfile(rt.db, v.id)).taste).toBeNull();
  });

  it('leaves History and is in the picks again after "Not seen", also with a rating over the mark', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'watched');
    await v.mark(SICARIO, 'watched');
    await v.mark(SICARIO, 'dislike');
    for (const id of [PRIMER, SICARIO]) {
      await v.remove(id, 'history');
      expect(await v.state(id)).toEqual({ onList: false, rated: null, excluded: false, liked: false });
    }
    expect(await v.rows()).toBe(0);
  });

  it('stays out of the picks when it is saved, and the mark ends an older list mark', async () => {
    const v = await viewer();
    await v.mark(PRIMER, 'watched');
    await v.mark(PRIMER, 'watchlist');
    expect(await v.state(PRIMER)).toMatchObject({ onList: true, rated: 'watched', excluded: true });
    await v.mark(SICARIO, 'watchlist');
    await v.mark(SICARIO, 'watched');
    expect(await v.state(SICARIO)).toMatchObject({ onList: false, rated: 'watched' });
  });

  it.each<[ReactionKind, ReactionKind | null]>([
    ['dislike', 'watchlist'],
    ['dislike', null],
    ['watched', 'watchlist'],
    ['watched', null],
  ])('is not written over the mark %s (then %s); the answer names the present one', async (kind, then) => {
    const v = await viewer();
    await v.mark(PRIMER, kind);
    if (then) await v.mark(PRIMER, then);
    const [state, rows, { taste }] = [await v.state(PRIMER), await v.rows(), await loadProfile(rt.db, v.id)];
    const answer = await v.send(PRIMER, 'watched');
    expect(answer).toMatchObject({ changed: false, state: { seenKind: kind, onList: then != null } });
    expect(await v.rows()).toBe(rows);
    expect(await v.state(PRIMER)).toEqual(state);
    expect((await loadProfile(rt.db, v.id)).taste).toEqual(taste);
  });

  it('is written once by requests sent at the same time', async () => {
    const v = await viewer();
    await Promise.all([1, 2, 3].map(() => v.send(PRIMER, 'watched')));
    expect(await v.rows()).toBe(1);
  });
});

describe('the SQL and the helper', () => {
  it('give the same marks for every short sequence of reactions', async () => {
    const kinds: ReactionKind[] = ['love', 'watchlist', 'hide', 'watched'];
    const sequences = [1, 2, 3].flatMap((n) => Array.from({ length: kinds.length ** n }, (_, i) => Array.from({ length: n }, (_, d) => kinds[Math.floor(i / kinds.length ** d) % kinds.length]!)));
    const v = await viewer();
    // The same time for all rows of a film: the id breaks the tie.
    const createdAt = new Date();
    const films = sequences.map((_, i) => `Q9900${i}`);
    await h.db.insert(film).values(films.map((id) => ({ id, title: id })));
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
