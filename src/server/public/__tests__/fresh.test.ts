import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../../../data/releases/window.ts';
import type { DbHandle } from '../../../db/client.ts';
import { loadFixtureReleases } from '../../../db/load-fixture.ts';
import { film, filmMood, newRelease, titleOverride } from '../../../db/schema.ts';
import { byTitle } from '../../../engine/__tests__/fixture-source.ts';
import { getRuntime } from '../../runtime.ts';
import { freshResponse } from '../schemas.ts';
import { openCatalog, runtimeOn, send, TODAY } from './helpers.ts';

vi.mock('../../runtime.ts', async (original) => ({ ...(await original<typeof import('../../runtime.ts')>()), getRuntime: vi.fn() }));

const PERFECT_DAYS = byTitle('Perfect Days');
const PADDINGTON = byTitle('Paddington 2');
const ARRIVAL = byTitle('Arrival');
const PLANTED = [PERFECT_DAYS, PADDINGTON, ARRIVAL];
const MINOR_BANDS = [undefined, 'under_10', '10_12', '13_15', '16_17'];

let h: DbHandle;
let films: Array<typeof film.$inferSelect>;
let moods: Array<typeof filmMood.$inferSelect>;

const serve = async () => void vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h));
const untag = () => h.db.update(filmMood).set({ family: null, tagMinAge: null }).where(inArray(filmMood.filmId, PLANTED));
async function fresh(body: object) {
  const res = await send(['fresh', body]);
  const answer: unknown = await res.json();
  expect(res.status, JSON.stringify(answer)).toBe(200);
  return freshResponse.parse(answer);
}
const idsOf = async (body: object) => (await fresh({ k: 10, ...body })).items.map((i) => i.id).sort();

beforeAll(async () => {
  h = await openCatalog();
  films = await h.db.select().from(film).where(inArray(film.id, PLANTED));
  moods = await h.db.select().from(filmMood).where(inArray(filmMood.filmId, PLANTED));
}, 120_000);
beforeEach(async () => {
  vi.stubEnv('CINEMATCH_TODAY', TODAY);
  await serve();
});
afterEach(async () => {
  for (const { id, ...f } of films) await h.db.update(film).set(f).where(eq(film.id, id));
  for (const { filmId, ...m } of moods) await h.db.update(filmMood).set(m).where(eq(filmMood.filmId, filmId));
  await h.db.delete(titleOverride);
  await loadFixtureReleases(h.db, TODAY);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

describe('the films of the last two years', () => {
  it('are picked with their release day, a reason and the range', async () => {
    const { items, window, audience } = await fresh({ ageBand: 'adult' });
    expect(items).toEqual([expect.objectContaining({ id: PERFECT_DAYS, releaseDate: '2023-05-25', fresh: true, reason: expect.stringMatching(/\w/) })]);
    expect(window).toEqual({ from: '2022-06-01', to: TODAY });
    expect(audience).toEqual({ ageBand: 'adult', assumed: false });
  });

  it('can be none', async () => {
    vi.stubEnv('CINEMATCH_TODAY', '2026-12-24');
    expect(await idsOf({ mood: 'cozy', ageBand: 'adult' })).toEqual([]);
  });

  it('leave out a film known only by its year, and the films the caller excludes', async () => {
    expect(await idsOf({ ageBand: 'adult', exclude: [PERFECT_DAYS] })).toEqual([]);
    await h.db.update(film).set({ releaseDate: '2023-01-01' }).where(eq(film.id, PERFECT_DAYS));
    await serve();
    expect(await idsOf({ ageBand: 'adult' })).toEqual([]);
  });

  it('show without age tags to an adult only, in the fresh lane and in no lane', async () => {
    const both = [PERFECT_DAYS, PADDINGTON].sort();
    await h.db.update(film).set({ lane: 'fresh', releaseDate: '2024-03-01' }).where(eq(film.id, PERFECT_DAYS));
    await h.db.update(film).set({ lane: null, releaseDate: '2024-03-01' }).where(eq(film.id, PADDINGTON));
    await serve();
    expect(await idsOf({})).toEqual(both);
    await untag();
    await serve();
    expect(await idsOf({ ageBand: 'adult' })).toEqual(both);
    for (const ageBand of MINOR_BANDS) expect(await idsOf({ ageBand }), ageBand).toEqual([]);
  });
});

describe('the cinema releases', () => {
  const cinema = { cinemaRelease: true, ageBand: 'adult' };

  it('are the catalogue films of the release list, each with a reason, in a range of 56 days', async () => {
    const { items, window } = await fresh({ ...cinema, k: 10 });
    expect(items.map((i) => i.id).sort()).toEqual([...PLANTED].sort());
    for (const i of items) expect(i.reason).toMatch(/\w/);
    expect(window).toEqual({ from: addDays(TODAY, -56), to: TODAY });
  });

  it('need a cinema channel, a visible film and a filled list', async () => {
    await h.db.update(newRelease).set({ channels: ['streaming'] }).where(eq(newRelease.id, ARRIVAL));
    await h.db.insert(titleOverride).values({ kind: 'film', titleId: PADDINGTON, hidden: true });
    await serve();
    expect(await idsOf(cinema)).toEqual([PERFECT_DAYS]);
    await h.db.delete(newRelease);
    expect(await idsOf(cinema)).toEqual([]);
  });

  it('show without age tags to an adult only, also when the catalogue has an old release day', async () => {
    await untag();
    await serve();
    expect(await idsOf(cinema)).toHaveLength(3);
    for (const ageBand of MINOR_BANDS) expect(await idsOf({ ...cinema, ageBand }), ageBand).toEqual([]);
  });

  it('suit the age band', async () => {
    await h.db.update(film).set({ minAge: 18, mpaRating: 'NC-17' }).where(eq(film.id, ARRIVAL));
    await serve();
    expect(await idsOf(cinema)).toContain(ARRIVAL);
    for (const ageBand of MINOR_BANDS) expect(await idsOf({ ...cinema, ageBand }), ageBand).not.toContain(ARRIVAL);
    expect(await idsOf({ ...cinema, ageBand: 'under_10' })).toEqual([PADDINGTON]);
  });
});

it.each([{ cinemaRelease: false }, { mood: 'sleepy' }, { k: 11 }, { released: { from: '2024-01-01', to: '2024-02-01' } }, { text: 'something new' }])('answers 400 to %j', async (body) => {
  expect((await send(['fresh', body])).status).toBe(400);
});
