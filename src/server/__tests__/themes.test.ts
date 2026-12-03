import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { readFixture } from '../../db/load-fixture.ts';
import { tvSeries, tvSeriesWatch } from '../../db/schema.ts';
import { minorRule, NO_RULE } from '../../engine/age.ts';
import { familyFilm } from '../../engine/filters.ts';
import { handleProfile, handleReactionDelete, handleReactionPost } from '../api.ts';
import { createPgSource, loadCatalog } from '../candidates.ts';
import { writeOverride } from '../overrides.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { EMPTY_ABOUT, type AboutYou } from '../about-answers.ts';
import { badgeProgress, MIN_THEME_TITLES, orderThemes, PACK_SIZE, THEME_IDS, themeOffers, themePack, visibleThemes, type ThemeId } from '../themes.ts';

const stub: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM)) };
let h: DbHandle;
let rt: Runtime;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stub });
}, 60_000);
afterAll(async () => {
  await h.close();
});

/** A new device profile: its cookie and its id. */
const newProfile = async () => {
  const cookie = (await handleProfile(rt, new Request('http://localhost/api/v1/profile'))).headers.get('set-cookie')!.split(';')[0]!;
  return { cookie, id: decodeURIComponent(cookie.split('=')[1]!).split('.')[0]! };
};
const send = (method: string, p: { cookie: string }, body: unknown) =>
  new Request('http://localhost/api/v1/reactions', { method, headers: { 'content-type': 'application/json', cookie: p.cookie }, body: JSON.stringify(body) });
const dramaIds = async () => (await h.db.execute<{ id: string }>(sql`select id from film where 'drama' = any(genre_buckets) order by substring(id from 2)::bigint`)).rows.map((r) => r.id);
const progress = async (p: { id: string }, theme: ThemeId) => Object.fromEntries((await badgeProgress(h.db, p.id, [theme])).map((b) => [b.kind, b]));

describe('themes on the fixture catalog', () => {
  it('shows exactly the themes with at least ten fixture films: drama, thriller, crime, comedy, 2000s and 2010s', async () => {
    const films = readFixture();
    const count = (pred: (f: (typeof films)[number]) => boolean) => films.filter(pred).length;
    const visible = visibleThemes(await rt.themeCounts(NO_RULE));
    expect(visible).toEqual(['comedy', 'drama', 'thriller', 'crime', '2000s', '2010s']);
    for (const g of ['comedy', 'drama', 'thriller', 'crime']) expect(count((f) => f.genre_buckets.includes(g))).toBeGreaterThanOrEqual(MIN_THEME_TITLES);
    for (const g of ['action', 'horror', 'science_fiction', 'romance']) expect(count((f) => f.genre_buckets.includes(g))).toBeLessThan(MIN_THEME_TITLES);
    expect(count((f) => f.year != null && f.year >= 1990 && f.year < 2000)).toBeLessThan(MIN_THEME_TITLES);
  });

  it('fills the drama pack with 10 to 24 visible, embedded films, the best-known first', async () => {
    const ids = await themePack(h.db, 'drama', NO_RULE);
    expect(ids.length).toBeGreaterThanOrEqual(10);
    expect(ids.length).toBeLessThanOrEqual(PACK_SIZE);
    const rows = await h.db.execute<{ id: string; sitelinks: number; embedded: boolean }>(
      sql`select f.id, f.sitelinks, exists (select 1 from film_embedding e where e.film_id = f.id) as embedded from film f where f.id = any(${`{${ids.join(',')}}`}::text[])`,
    );
    const byId = new Map(rows.rows.map((r) => [r.id, r]));
    expect(ids.every((id) => byId.get(id)!.embedded)).toBe(true);
    const links = ids.map((id) => byId.get(id)!.sitelinks);
    expect(links).toEqual([...links].sort((a, b) => b - a));
  });

  it("gives a child's pack only kids-safe films, or offers no pack", async () => {
    const rule = minorRule({ birthYear: 2016, refYear: 2026 });
    const offers = themeOffers(await rt.themeCounts(NO_RULE), await rt.themeCounts(rule));
    const drama = offers.find((o) => o.id === 'drama')!;
    const ids = await themePack(h.db, 'drama', rule);
    if (drama.pack) {
      const { films } = await loadCatalog(h.db, { effective: true });
      for (const id of ids) expect(familyFilm(films.find((f) => f.id === id)!)).toBe(true);
    } else expect(ids.length).toBeLessThan(MIN_THEME_TITLES);
    expect(offers.map((o) => o.id)).toEqual(visibleThemes(await rt.themeCounts(NO_RULE)));
  });

  it('drops a film an admin hides from the pack and, after the index is invalidated, from the counts', async () => {
    const before = await themePack(h.db, 'drama', NO_RULE);
    const counted = (await rt.themeCounts(NO_RULE)).get('drama')!;
    await writeOverride(h.db, 'film', before[0]!, { hidden: true });
    expect(await themePack(h.db, 'drama', NO_RULE)).not.toContain(before[0]);
    rt.invalidateIndex();
    expect((await rt.themeCounts(NO_RULE)).get('drama')).toBe(counted - 1);
    await writeOverride(h.db, 'film', before[0]!, { hidden: false });
    rt.invalidateIndex();
  });
});

describe('themes from the "About you" answers', () => {
  const about = (a: Partial<AboutYou>): AboutYou => ({ ...EMPTY_ABOUT, ...a });
  const offers = THEME_IDS.map((id) => ({ id, pack: id !== 'series' }));

  it('puts loved genres first in the viewer order, then the themes of liked eras, and drops never genres', () => {
    const ordered = orderThemes(offers, about({ lovedGenres: ['crime', 'comedy'], eras: ['2010s_now'], neverGenres: ['thriller'] })).map((o) => o.id);
    const first: ThemeId[] = ['crime', 'comedy', '2010s', '2020s'];
    expect(ordered).toEqual([...first, ...THEME_IDS.filter((id) => !first.includes(id) && id !== 'thriller')]);
    expect(orderThemes(offers, null)).toEqual(offers);
  });

  it('leaves films of a never genre out of a pack', async () => {
    const drama = await themePack(h.db, 'drama', NO_RULE);
    const withoutCrime = await themePack(h.db, 'drama', NO_RULE, ['crime']);
    const crime = new Set((await h.db.execute<{ id: string }>(sql`select id from film where 'crime' = any(genre_buckets)`)).rows.map((r) => r.id));
    expect(drama.some((id) => crime.has(id))).toBe(true);
    expect(withoutCrime.length).toBeGreaterThan(0);
    expect(withoutCrime.some((id) => crime.has(id))).toBe(false);
  });
});

describe('badges', () => {
  it('counts rated and loved films of a theme from the latest rating, and follows a change and a clear', async () => {
    const p = await newProfile();
    const ten = (await dramaIds()).slice(0, 10);
    expect(ten).toHaveLength(10);
    for (const [i, filmId] of ten.entries()) await handleReactionPost(rt, send('POST', p, { filmId, kind: i < 7 ? 'love' : 'seen' }));
    expect(await progress(p, 'drama')).toEqual({
      rated: { themeId: 'drama', kind: 'rated', count: 10, goal: 10, earned: true },
      loved: { themeId: 'drama', kind: 'loved', count: 7, goal: 10, earned: false },
    });

    await handleReactionPost(rt, send('POST', p, { filmId: ten[0], kind: 'seen' }));
    expect((await progress(p, 'drama')).loved!.count).toBe(6);

    await handleReactionDelete(rt, send('DELETE', p, { filmId: ten[1], list: 'history' }));
    expect(await progress(p, 'drama')).toMatchObject({ rated: { count: 9, earned: false }, loved: { count: 5 } });
  });

  it('counts an old 1-10 rating on a "seen" row as rated and never as loved', async () => {
    const p = await newProfile();
    const [a, b] = await dramaIds();
    // A "seen" rating of 8 or more is stored as "love", so the old rows that stay "seen" are rated 1-7.
    await handleReactionPost(rt, send('POST', p, { filmId: a, kind: 'seen', rating: 3 }));
    await handleReactionPost(rt, send('POST', p, { filmId: b, kind: 'seen', rating: 7 }));
    expect(await progress(p, 'drama')).toMatchObject({ rated: { count: 2 }, loved: { count: 0 } });
  });

  it('counts only rated series, and loved from a rating of 8', async () => {
    const p = await newProfile();
    const series = (await h.db.select({ id: tvSeries.id }).from(tvSeries)).map((s) => s.id);
    await h.db.insert(tvSeriesWatch).values([null, 3, 7, 8, 10].map((rating, i) => ({ profileId: p.id, seriesId: series[i]!, rating })));
    expect(await progress(p, 'series')).toMatchObject({ rated: { count: 4 }, loved: { count: 2 } });
  });
});
