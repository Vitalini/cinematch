import { eq, sql } from 'drizzle-orm';
import * as fc from 'fast-check';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM } from '../../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { film, filmEmbedding, profile, profileTaste, reaction, REACTION_KINDS, tvSeries } from '../../../db/schema.ts';
import { profileMarks, profileLists, rebuildTaste } from '../../reactions.ts';
import { exportMarks, importMarks, readMarks, type MarksFile } from '../marks-io.ts';

let h: DbHandle;
let id: string;
const at = '2020-01-01T00:00:00.000Z';
const empty = (): MarksFile => ({ format: 'cinematch-profile-marks', version: 1, label: 'Test', exportedAt: at, reactions: [], series: [] });
const mark = (createdAt = at): MarksFile['reactions'][number] => ({ filmId: 'Q1', kind: 'love', rating: 9, createdAt });
const series = (updatedAt = at): MarksFile['series'][number] => ({ seriesId: 'Q3', seasonsSeen: 2, rating: 8, markedAt: at, updatedAt });
const read = (body: string, headers: Record<string, string> = {}) => readMarks(new Request('http://localhost/import', { method: 'POST', body, headers }));
const stable = ({ exportedAt: _at, ...file }: MarksFile) => file;
beforeAll(async () => {
  h = await openDb('memory:');
  await h.db.insert(film).values([{ id: 'Q1', title: 'One' }, { id: 'Q2', title: 'Two' }]);
  const vector = Array.from({ length: EMBEDDING_DIM }, (_, i) => i === 0 ? 1 : 0);
  await h.db.insert(filmEmbedding).values({ filmId: 'Q1', model: 'stub', embedding: vector, textHash: 'test' });
  await h.db.insert(tvSeries).values({ id: 'Q3', title: 'Series' });
});
afterAll(async () => { await h.close(); });
beforeEach(async () => {
  await h.db.delete(profile);
  id = (await h.db.insert(profile).values({ label: 'Test' }).returning())[0]!.id;
});

it('marks the profile as seen, so the clean-up of empty profiles that waits for it passes it by', async () => {
  await h.db.update(profile).set({ lastSeenAt: sql`now() - interval '25 hours'` }).where(eq(profile.id, id));
  await importMarks(h.db, id, { ...empty(), reactions: [mark()] });
  const [row] = await h.db.select({ recent: sql<boolean>`${profile.lastSeenAt} > now() - interval '1 minute'` }).from(profile).where(eq(profile.id, id));
  expect(row).toEqual({ recent: true });
});

describe('marks export and import', () => {
  it('leaves out a "Seen it" that comes after a rating, whichever of the two was there first', async () => {
    const watched = { ...mark('2021-01-01T00:00:00.000Z'), kind: 'watched' as const, rating: null };
    await importMarks(h.db, id, { ...empty(), reactions: [mark()] });
    expect(await importMarks(h.db, id, { ...empty(), reactions: [watched] })).toMatchObject({ imported: 0, skipped: 1 });
    expect((await exportMarks(h.db, id)).reactions.map((r) => r.kind)).toEqual(['love']);

    const other = (await importMarks(h.db, null, { ...empty(), reactions: [watched] })).profileId;
    const file = { ...empty(), reactions: [mark(), watched] };
    expect(await importMarks(h.db, other, file)).toMatchObject({ imported: 1, skipped: 1 });
    expect(await importMarks(h.db, other, file)).toMatchObject({ imported: 0, skipped: 2 });
    expect((await exportMarks(h.db, other)).reactions.map((r) => r.kind)).toEqual(['love']);
  });

  it('round-trips the whole log, latest marks, ratings, lists, series and rebuilt taste', async () => {
    const file = { ...empty(), reactions: [mark(), { ...mark('2021-01-01T00:00:00.000Z'), kind: 'seen' as const, rating: 6 }, { ...mark(), filmId: 'Q2', kind: 'watchlist' as const, rating: null }], series: [series()] };
    await importMarks(h.db, id, file);
    const exported = await exportMarks(h.db, id);
    expect(exported.reactions).toHaveLength(3);
    expect(exported.reactions[0]).not.toHaveProperty('requestId');
    const target = await importMarks(h.db, null, exported);
    expect(stable(await exportMarks(h.db, target.profileId))).toEqual(stable(exported));
    expect(await profileMarks(h.db, target.profileId)).toEqual(await profileMarks(h.db, id));
    expect(await profileLists(h.db, target.profileId)).toEqual(await profileLists(h.db, id));
    const tastes = await h.db.select({ taste: profileTaste.taste, nRated: profileTaste.nRated }).from(profileTaste);
    expect(tastes[0]).toEqual(tastes[1]);
    // A weighted film produces an actual vector, not only matching null tastes.
    await h.db.insert(reaction).values({ profileId: id, filmId: 'Q1', kind: 'love' });
    await rebuildTaste(h.db, id);
    const withTaste = await importMarks(h.db, null, await exportMarks(h.db, id));
    const sourceTaste = (await h.db.select().from(profileTaste).where(eq(profileTaste.profileId, id)))[0]!;
    const copyTaste = (await h.db.select().from(profileTaste).where(eq(profileTaste.profileId, withTaste.profileId)))[0]!;
    expect(sourceTaste.taste).not.toBeNull();
    expect(copyTaste.taste).toEqual(sourceTaste.taste);
    expect(copyTaste.nRated).toBe(sourceTaste.nRated);
  });

  it('leaves the "About you" answers of the target profile unchanged', async () => {
    const about = { watchWith: ['kids' as const], lovedGenres: ['animation' as const], neverGenres: [], eras: [], intensity: 'gentle' as const };
    await h.db.update(profile).set({ about }).where(eq(profile.id, id));
    await importMarks(h.db, id, { ...empty(), label: 'Renamed', reactions: [mark()] });
    expect((await h.db.select({ about: profile.about }).from(profile).where(eq(profile.id, id)))[0]!.about).toEqual(about);
  });

  it('imports twice without adding events, including duplicates within the file', async () => {
    const file = { ...empty(), reactions: [mark(), mark()], series: [series(), series()] };
    expect(await importMarks(h.db, id, file)).toMatchObject({ imported: 2, skipped: 2 });
    expect(await importMarks(h.db, id, file)).toMatchObject({ imported: 0, skipped: 4 });
    expect((await exportMarks(h.db, id)).reactions).toHaveLength(1);
  });

  it('keeps a newer local film and series mark when importing older marks', async () => {
    await importMarks(h.db, id, { ...empty(), reactions: [{ ...mark('2022-01-01T00:00:00.000Z'), kind: 'hide' }], series: [{ ...series('2022-01-01T00:00:00.000Z'), rating: 3 }] });
    expect(await importMarks(h.db, id, { ...empty(), reactions: [mark()], series: [series()] })).toMatchObject({ imported: 1, skipped: 1 });
    expect((await profileMarks(h.db, id))[0]!.kind).toBe('hide');
    expect((await exportMarks(h.db, id)).series[0]!.rating).toBe(3);
  });

  it('sorts out-of-order film events and keeps the newest imported series mark', async () => {
    await importMarks(h.db, id, { ...empty(), reactions: [{ ...mark('2022-01-01T00:00:00.000Z'), kind: 'hide' }, mark()], series: [series('2022-01-01T00:00:00.000Z'), { ...series(), rating: 2 }] });
    expect((await profileMarks(h.db, id))[0]!.kind).toBe('hide');
    expect((await exportMarks(h.db, id)).series[0]!.rating).toBe(8);
    await importMarks(h.db, id, { ...empty(), series: [{ ...series('2023-01-01T00:00:00.000Z'), rating: 10 }] });
    expect((await exportMarks(h.db, id)).series[0]!.rating).toBe(10);
  });

  it('skips and counts "not seen" marks from an older file, storing nothing for them', async () => {
    const notSeen = (filmId: string) => ({ ...mark(), filmId, kind: 'not_seen' as const, rating: null });
    expect(await importMarks(h.db, id, { ...empty(), reactions: [notSeen('Q1'), notSeen('Q2'), mark('2021-01-01T00:00:00.000Z')] })).toMatchObject({ imported: 1, skipped: 2 });
    expect((await exportMarks(h.db, id)).reactions.map((r) => r.kind)).toEqual(['love']);
  });

  it('leaves out a film whose latest event in the file is "not seen", as migration 0004 does', async () => {
    const at = (kind: 'love' | 'watchlist' | 'not_seen', createdAt: string, filmId = 'Q1') => ({ ...mark(createdAt), filmId, kind, rating: null });
    const file = { ...empty(), reactions: [at('love', '2020-01-01T00:00:00.000Z'), at('not_seen', '2020-02-01T00:00:00.000Z'), at('not_seen', '2020-01-01T00:00:00.000Z', 'Q2'), at('watchlist', '2020-02-01T00:00:00.000Z', 'Q2')] };
    expect(await importMarks(h.db, id, file)).toMatchObject({ imported: 1, skipped: 3 });
    expect((await exportMarks(h.db, id)).reactions.map((r) => [r.filmId, r.kind])).toEqual([['Q2', 'watchlist']]);
  });

  it('skips and counts unknown film and series ids', async () => {
    expect(await importMarks(h.db, id, { ...empty(), reactions: [mark(), { ...mark(), filmId: 'Q999' }], series: [{ ...series(), seriesId: 'Q999' }] })).toMatchObject({ imported: 1, unknown: 2 });
  });

  it('rejects wrong format or version with 400 and creates no profile', async () => {
    for (const patch of [{ format: 'other' }, { version: 2 }]) {
      await expect(read(JSON.stringify({ ...empty(), ...patch }))).rejects.toMatchObject({ status: 400, code: 'invalid_request' });
      await expect(importMarks(h.db, null, { ...empty(), ...patch })).rejects.toMatchObject({ status: 400 });
    }
    expect(await h.db.select().from(profile)).toHaveLength(1);
  });

  it('rejects a 6 MB stream without relying on Content-Length', async () => {
    await expect(read(' '.repeat(6 * 1024 * 1024))).rejects.toMatchObject({ status: 400, code: 'invalid_request' });
    await expect(read('{}', { 'content-length': String(6 * 1024 * 1024) })).rejects.toMatchObject({ status: 400 });
  });

  it('rejects 100,001 marks, including the combined film and series count', async () => {
    await expect(importMarks(h.db, id, { ...empty(), reactions: Array.from({ length: 100_001 }, () => mark()) })).rejects.toMatchObject({ status: 400 });
    await expect(importMarks(h.db, id, { ...empty(), reactions: Array.from({ length: 100_000 }, () => mark()), series: [series()] })).rejects.toMatchObject({ status: 400 });
  });

  it('rejects malformed JSON, invalid ratings, dates and series seasons', async () => {
    await expect(read('{')).rejects.toMatchObject({ status: 400, code: 'invalid_json' });
    for (const patch of [{ rating: 11 }, { createdAt: 'yesterday' }, { createdAt: '9999-01-01T00:00:00Z' }, { createdAt: '0000-01-01T00:00:00Z' }, { kind: 'other' }]) {
      await expect(importMarks(h.db, id, { ...empty(), reactions: [{ ...mark(), ...patch }] })).rejects.toMatchObject({ status: 400 });
    }
    await expect(importMarks(h.db, id, { ...empty(), series: [{ ...series(), seasonsSeen: 0 }] })).rejects.toMatchObject({ status: 400 });
    await expect(importMarks(h.db, null, { ...empty(), label: 'a\0b' })).rejects.toMatchObject({ status: 400 });
  });

  it('preserves microseconds, same-time event order and idempotence of a local export', async () => {
    await h.db.insert(reaction).values([
      { profileId: id, filmId: 'Q1', kind: 'love', createdAt: sql`'2020-01-01T00:00:00.000001Z'::timestamptz` },
      { profileId: id, filmId: 'Q1', kind: 'hide', createdAt: sql`'2020-01-01T00:00:00.000002Z'::timestamptz` },
      { profileId: id, filmId: 'Q1', kind: 'watchlist', createdAt: sql`'2020-01-01T00:00:00.000002Z'::timestamptz` },
    ]);
    const file = await exportMarks(h.db, id);
    expect(await importMarks(h.db, id, file)).toMatchObject({ imported: 0, skipped: 3 });
    const copy = await importMarks(h.db, null, file);
    expect(stable(await exportMarks(h.db, copy.profileId))).toEqual(stable(file));
    expect((await profileMarks(h.db, copy.profileId))[0]!.kind).toBe('watchlist');
  });

  it('export → import → export is stable apart from exportedAt (property)', async () => {
    const event = fc.record({ filmId: fc.constantFrom('Q1', 'Q2'), kind: fc.constantFrom(...REACTION_KINDS), rating: fc.option(fc.integer({ min: 1, max: 10 }), { nil: null }), tick: fc.integer({ min: 0, max: 20 }) });
    await fc.assert(fc.asyncProperty(fc.array(event, { maxLength: 30 }), fc.option(fc.integer({ min: 1, max: 10 }), { nil: null }), async (events, seriesRating) => {
      const first = await importMarks(h.db, null, {
        ...empty(), reactions: events.map(({ tick, ...r }) => ({ ...r, createdAt: new Date(Date.UTC(2020, 0, 1) + tick).toISOString() })),
        series: [{ ...series(), rating: seriesRating }],
      });
      const exported = await exportMarks(h.db, first.profileId);
      const second = await importMarks(h.db, null, exported);
      expect(stable(await exportMarks(h.db, second.profileId))).toEqual(stable(exported));
      await h.db.delete(profile).where(eq(profile.id, first.profileId));
      await h.db.delete(profile).where(eq(profile.id, second.profileId));
    }), { numRuns: 25 });
  });
});
