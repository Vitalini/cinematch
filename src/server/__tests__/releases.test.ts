import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, STEP } from '../../data/releases/window.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { loadFixtureReleases } from '../../db/load-fixture.ts';
import { film, filmMood, newRelease, profile, recommendationLog, setupStep } from '../../db/schema.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { NO_RULE, TEEN_AGE } from '../../engine/age.ts';
import { handleProfileFresh, handleProfilePatch, handleReactionPost } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import { writeOverride } from '../overrides.ts';
import { releaseList, type ReleaseItem } from '../release-list.ts';
import type { ProfileReleaseList } from '../releases.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { newProfile } from './profiles.ts';

const TODAY = '2026-06-15';
const BASE = 'http://localhost/api/v1';
let h: DbHandle;
let rt: Runtime;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: () => Promise.reject(new Error('no model in this test')) });
}, 60_000);
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  vi.stubEnv('CINEMATCH_TODAY', TODAY);
  await loadFixtureReleases(h.db, TODAY);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const teen = { ...NO_RULE, teenAge: TEEN_AGE };
const kids = { ...NO_RULE, kids: true };
const list = (window: 'now' | 'soon', rule = NO_RULE, today = TODAY) => releaseList(h.db, { window, today, rule });
const idsOf = (l: { items: ReleaseItem[] }) => l.items.map((i) => i.id);
const byViews = (a: ReleaseItem, b: ReleaseItem) => (b.views7d ?? -1) - (a.views7d ?? -1);

type Row = typeof newRelease.$inferInsert;
const row = (id: string, fields: Partial<Row> = {}): Row => ({ id, title: `Film ${id}`, article: `Film ${id}`, releaseDate: addDays(TODAY, -10), views7d: 1000, refreshedAt: new Date(`${TODAY}T00:00:00Z`), ...fields });
/** Replaces the rows of the last run. */
async function fill(rows: Row[]) {
  await h.db.delete(newRelease);
  await h.db.insert(newRelease).values(rows);
}

/** A device profile and the calls it makes. */
async function person(patch: Record<string, unknown> = {}) {
  const cookie = await newProfile(rt);
  const send = (method: string, path: string, body?: unknown) =>
    new Request(`${BASE}${path}`, { method, headers: { 'content-type': 'application/json', cookie }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  if (Object.keys(patch).length) expect((await handleProfilePatch(rt, send('PATCH', '/profile', patch))).status).toBe(200);
  return {
    react: (filmId: string, kind: string) => handleReactionPost(rt, send('POST', '/reactions', { filmId, kind })),
    fresh: async (query: string): Promise<ProfileReleaseList> => (await handleProfileFresh(rt, send('GET', `/profile/fresh?${query}`))).json(),
  };
}
const about = (fields: Record<string, unknown>) => ({ about: { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null, ...fields } });
const bornFor = (age: number) => ({ birthYear: new Date().getUTCFullYear() - age });

describe('releaseList', () => {
  it('lists "now" by views and "soon" by date, with their day', async () => {
    const now = await list('now');
    expect(now).toMatchObject({ window: 'now', asOf: TODAY, viewsThrough: addDays(TODAY, -2), stale: false });
    expect(now.items.length).toBeGreaterThanOrEqual(6);
    expect(now.items).toEqual([...now.items].sort(byViews));
    expect(new Set(now.items.flatMap((i) => i.channels))).toEqual(new Set(['cinema', 'streaming', 'tv', 'video']));
    expect(now.items.some((i) => i.channels.length === 0 && !i.cinemaRelease)).toBe(true);

    const soon = await list('soon');
    const days = soon.items.map((i) => i.releaseDate);
    expect(days).toHaveLength(25);
    expect(days).toEqual([...days].sort());
    expect(soon.items.every((i) => i.listedAt === null)).toBe(true);
  });

  it('gives the facts of a film, with and without a catalogue entry', async () => {
    const { items } = await list('now');
    expect(items.find((i) => i.title === 'Arrival')).toEqual({
      id: byTitle('Arrival'),
      title: 'Arrival',
      releaseDate: addDays(TODAY, -12),
      country: 'United States',
      releases: [{ day: addDays(TODAY, -12), country: 'United States', placeKind: 'country', channel: 'cinema', source: 'wikidata', revision: null }],
      channels: ['cinema'],
      cinemaRelease: true,
      genres: expect.arrayContaining(['science_fiction']),
      runtimeMin: expect.any(Number),
      articleUrl: 'https://en.wikipedia.org/wiki/Arrival',
      views7d: 91500,
      minAge: 13,
      inCatalogue: true,
      listedAt: `${TODAY}T00:00:00.000Z`,
    });
    expect(items.find((i) => i.title === 'The Orchard Below')).toMatchObject({ inCatalogue: false, minAge: null, genres: ['horror'], runtimeMin: 99, country: 'Ireland' });
  });

  it('shows only the films the last run saw', async () => {
    await fill([row('Q9100000001'), row('Q9100000002', { refreshedAt: new Date(`${addDays(TODAY, -1)}T00:00:00Z`) })]);
    expect(idsOf(await list('now'))).toEqual(['Q9100000001']);
  });

  it('lists the 100 most viewed, "soon" then by date', async () => {
    const rows = Array.from({ length: 130 }, (_, i) => row(`Q${9100000000 + i}`, { views7d: 10_000 - i, releaseDate: addDays(TODAY, 89 - (i % 80)) }));
    await fill(rows);
    const { items } = await list('soon');
    expect(new Set(items.map((i) => i.id))).toEqual(new Set(rows.slice(0, 100).map((r) => r.id)));
    expect(items.map((i) => i.releaseDate)).toEqual(items.map((i) => i.releaseDate).sort());
  });

  it('applies the age rule before the cap', async () => {
    const [arrival] = await h.db.select().from(film).where(eq(film.id, byTitle('Arrival')));
    const [mood] = await h.db.select().from(filmMood).where(eq(filmMood.filmId, arrival!.id));
    const rows = Array.from({ length: 130 }, (_, i) => row(`Q${9200000000 + i}`, { views7d: 10_000 - i }));
    const allowed = rows.slice(40);
    await h.db.insert(film).values(allowed.map((r) => ({ ...arrival!, id: r.id, title: r.title, enwikiTitle: r.article })));
    await h.db.insert(filmMood).values(allowed.map((r) => ({ ...mood!, filmId: r.id })));
    await fill(rows);
    try {
      expect(idsOf(await list('now', teen))).toEqual(allowed.map((r) => r.id));
      expect((await list('now')).items).toHaveLength(100);
    } finally {
      await h.db.delete(filmMood).where(sql`${filmMood.filmId} like 'Q92000%'`);
      await h.db.delete(film).where(sql`${film.id} like 'Q92000%'`);
    }
  });

  it('gives no age for a film without an age tag, also when it has a rating', async () => {
    const id = byTitle('Arrival');
    const [mood] = await h.db.select().from(filmMood).where(eq(filmMood.filmId, id));
    await h.db.update(filmMood).set({ tagMinAge: null }).where(eq(filmMood.filmId, id));
    try {
      expect((await list('now')).items.find((i) => i.id === id)!.minAge).toBeNull();
    } finally {
      await h.db.update(filmMood).set({ tagMinAge: mood!.tagMinAge }).where(eq(filmMood.filmId, id));
    }
  });

  it('moves a film from "soon" to "now" at midnight without a refresh', async () => {
    const day = addDays(TODAY, 1);
    await fill([row('Q9100000001', { releaseDate: day })]);
    expect(idsOf(await list('soon'))).toEqual(['Q9100000001']);
    expect((await list('now')).items).toEqual([]);
    expect((await list('soon', NO_RULE, day)).items).toEqual([]);
    expect((await list('now', NO_RULE, day)).items).toMatchObject([{ id: 'Q9100000001', listedAt: `${day}T00:00:00.000Z` }]);
  });

  it('is stale after 2 days and has no day before the first refresh', async () => {
    expect((await list('now', NO_RULE, addDays(TODAY, 2))).stale).toBe(false);
    expect((await list('now', NO_RULE, addDays(TODAY, 3))).stale).toBe(true);
    await h.db.delete(newRelease);
    await h.db.delete(setupStep).where(eq(setupStep.name, STEP));
    expect(await list('now')).toEqual({ window: 'now', asOf: null, viewsThrough: null, stale: false, items: [] });
  });

  it('leaves a film hidden in the admin out for everybody', async () => {
    const id = byTitle('Paddington 2');
    const viewer = await person();
    await writeOverride(h.db, 'film', id, { hidden: true });
    try {
      expect(idsOf(await list('now'))).not.toContain(id);
      expect(idsOf(await viewer.fresh('window=now'))).not.toContain(id);
    } finally {
      await writeOverride(h.db, 'film', id, { hidden: false });
    }
    expect(idsOf(await list('now'))).toContain(id);
  });
});

describe('the age rule needs both tags in every lane', () => {
  const OUTSIDE = 'Q9100000001';
  const cases: Array<[string, string, (id: string) => Promise<unknown>]> = [
    ['a film outside the catalogue', OUTSIDE, async () => {}],
    ['a main-lane film without a mood row', "Kiki's Delivery Service", (id) => h.db.delete(filmMood).where(eq(filmMood.filmId, id))],
    ['a main-lane film without tags', "Kiki's Delivery Service", (id) => h.db.update(filmMood).set({ family: null, tagMinAge: null }).where(eq(filmMood.filmId, id))],
    [
      'a fresh-lane film without tags',
      "Kiki's Delivery Service",
      async (id) => {
        await h.db.update(film).set({ lane: 'fresh' }).where(eq(film.id, id));
        await h.db.update(filmMood).set({ family: null, tagMinAge: null }).where(eq(filmMood.filmId, id));
      },
    ],
    ['a film with family and no tag age', "Kiki's Delivery Service", (id) => h.db.update(filmMood).set({ tagMinAge: null }).where(eq(filmMood.filmId, id))],
    ['a film with a tag age and no family', "Kiki's Delivery Service", (id) => h.db.update(filmMood).set({ family: null }).where(eq(filmMood.filmId, id))],
    ['a tagged film the rule refuses', 'Hereditary', async () => {}],
  ];
  it.each(cases)('leaves out %s', async (_name, title, change) => {
    const id = title === OUTSIDE ? OUTSIDE : byTitle(title);
    const passes = byTitle('My Neighbor Totoro');
    const [filmRow] = await h.db.select().from(film).where(eq(film.id, id));
    const [mood] = await h.db.select().from(filmMood).where(eq(filmMood.filmId, id));
    await fill([row(id, { views7d: 5000 }), row(passes)]);
    await change(id);
    try {
      expect(idsOf(await list('now'))).toEqual([id, passes]);
      for (const rule of [teen, kids]) expect(idsOf(await list('now', rule))).toEqual([passes]);
      for (const patch of [bornFor(8), bornFor(15), bornFor(17), about({ watchWith: ['kids'] })]) {
        for (const order of ['views', 'taste']) {
          const body = await (await person(patch)).fresh(`window=now&order=${order}`);
          expect(idsOf(body)).toEqual([passes]);
          if (order === 'taste') expect(body.compared).toBe(1);
        }
      }
    } finally {
      if (filmRow) await h.db.update(film).set(filmRow).where(eq(film.id, id));
      if (mood) await h.db.insert(filmMood).values(mood).onConflictDoUpdate({ target: filmMood.filmId, set: mood });
    }
  });

  it('holds nothing in "soon" under any rule', async () => {
    await fill([row(byTitle('My Neighbor Totoro'), { releaseDate: addDays(TODAY, 10) })]);
    for (const patch of [bornFor(8), bornFor(17), about({ watchWith: ['kids'] })]) {
      expect(await (await person(patch)).fresh('window=soon')).toMatchObject({ items: [], empty: 'no-match' });
    }
    expect((await (await person()).fresh('window=soon')).items).toHaveLength(1);
  });
});

describe('profileReleaseList', () => {
  it('answers a browser without a profile as an adult with no answers, and starts no profile', async () => {
    const before = await h.db.$count(profile);
    const adult = await person();
    for (const query of ['window=now', 'window=soon', 'window=now&order=taste', 'window=now&company=kids']) {
      const res = await handleProfileFresh(rt, new Request(`${BASE}/profile/fresh?${query}`));
      expect(res.status).toBe(200);
      expect(res.headers.get('set-cookie')).toBeNull();
      const body = (await res.json()) as ProfileReleaseList;
      expect(body.items.length).toBeGreaterThan(0);
      expect(body).toEqual(await adult.fresh(query));
    }
    expect(await h.db.$count(profile)).toBe(before + 1);
  });

  it('applies the kids preset on the server, and a named company sets it aside', async () => {
    const parent = await person(about({ watchWith: ['kids'] }));
    const adult = await person();
    const preset = await parent.fresh('window=now');
    expect(preset.company).toBe('kids');
    expect(idsOf(preset)).toEqual([byTitle('Paddington 2')]);
    expect(idsOf(await adult.fresh('window=now&company=kids'))).toEqual(idsOf(preset));

    const any = await parent.fresh('window=now&company=any');
    expect(any.company).toBe('any');
    expect(idsOf(any)).toEqual(idsOf(await adult.fresh('window=now')));
    expect(any.items.length).toBeGreaterThan(preset.items.length);
  });

  it('keeps the age rule of the profile with every company', async () => {
    const child = await person(bornFor(15));
    const expected = idsOf(await child.fresh('window=now'));
    expect(expected).toContain(byTitle('Arrival'));
    for (const company of ['any', 'solo', 'couple']) expect(idsOf(await child.fresh(`window=now&company=${company}`))).toEqual(expected);
  });

  it('leaves out seen and hidden films and never genres, also outside the catalogue', async () => {
    const viewer = await person(about({ neverGenres: ['horror'] }));
    await viewer.react(byTitle('Paddington 2'), 'hide');
    await viewer.react(byTitle('Perfect Days'), 'seen');
    await viewer.react(byTitle('Arrival'), 'watchlist');
    const { items } = await viewer.fresh('window=now');
    const titles = items.map((i) => i.title);
    for (const gone of ['Paddington 2', 'Perfect Days', 'The Orchard Below']) expect(titles).not.toContain(gone);
    expect(titles).toContain('The Paper Observatory');
    expect(items.find((i) => i.title === 'Arrival')).toMatchObject({ onList: true, film: { id: byTitle('Arrival') } });
    expect(items.find((i) => i.title === 'The Lantern Ferry')).toMatchObject({ onList: false, film: null });
  });

  it.each(['kindBuckets', 'leadKinds'] as const)('leaves out a film whose wider kinds (%s) hold a never genre, in both orders', async (column) => {
    const viewer = await person(about({ neverGenres: ['romance'] }));
    const id = byTitle('Arrival');
    const listed = async () => [idsOf(await viewer.fresh('window=now')), idsOf(await viewer.fresh('window=now&order=taste'))].map((ids) => ids.includes(id));
    expect(await listed()).toEqual([true, true]);
    await h.db.update(film).set({ [column]: ['romance'] }).where(eq(film.id, id));
    try {
      expect(await listed()).toEqual([false, false]);
    } finally {
      await h.db.update(film).set({ [column]: [] }).where(eq(film.id, id));
    }
  });

  it('keeps the order of views for a profile with ratings, and compares by taste when asked', async () => {
    const viewer = await person();
    await viewer.react(byTitle('Coco'), 'love');
    const views = await viewer.fresh('window=now');
    expect(views).not.toHaveProperty('compared');
    expect(views.items).toEqual([...views.items].sort(byViews));

    const logged = () => h.db.$count(recommendationLog);
    const before = await logged();
    const taste = await viewer.fresh('window=now&order=taste');
    expect(await logged()).toBe(before);
    expect(idsOf(taste).sort()).toEqual(idsOf(views).sort());
    expect(taste.compared).toBe(3);
    const [compared, rest] = [taste.items.slice(0, 3), taste.items.slice(3)];
    for (const item of compared) expect(item).toMatchObject({ inCatalogue: true, why: expect.any(String), reasons: expect.arrayContaining([expect.any(String)]) });
    expect(rest).toEqual([...rest].sort(byViews));
    expect(rest.every((i) => i.why === undefined)).toBe(true);
  });

  it('says why it is empty', async () => {
    const viewer = await person();
    vi.stubEnv('CINEMATCH_TODAY', addDays(TODAY, 57));
    expect(await viewer.fresh('window=soon')).toMatchObject({ asOf: TODAY, stale: true });
    await fill([row('Q9100000001')]);
    expect(await viewer.fresh('window=now')).toMatchObject({ asOf: TODAY, stale: true, items: [], empty: 'stale' });

    await h.db.delete(newRelease);
    await h.db.delete(setupStep).where(eq(setupStep.name, STEP));
    expect(await viewer.fresh('window=now')).toMatchObject({ asOf: null, items: [], empty: 'never-filled' });
  });
});
