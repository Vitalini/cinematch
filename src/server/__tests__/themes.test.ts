import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { readFixture } from '../../db/load-fixture.ts';
import { tvSeries, tvSeriesWatch } from '../../db/schema.ts';
import { minorRule, NO_RULE } from '../../engine/age.ts';
import { childOk, familyFilm } from '../../engine/filters.ts';
import { handleProfile, handleReactionDelete, handleReactionPost } from '../api.ts';
import { createPgSource, loadCatalog } from '../candidates.ts';
import { onboardingFilms } from '../films.ts';
import { writeOverride } from '../overrides.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { EMPTY_ABOUT, type AboutYou } from '../about-answers.ts';
import { badgeProgress, MIN_THEME_TITLES, orderThemes, PACK_SIZE, THEME_IDS, themeOffers, themePack, visibleThemes, type ThemeId } from '../themes.ts';
import { GENRE_THEME_IDS } from '../theme-ids.ts';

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

  it('fills the drama pack with its primary-drama films first, then the other drama films, each part by sitelinks', async () => {
    const ids = await themePack(h.db, 'drama', NO_RULE);
    expect(ids.length).toBeGreaterThanOrEqual(10);
    expect(ids.length).toBeLessThanOrEqual(PACK_SIZE);
    const rows = await h.db.execute<{ id: string; sitelinks: number; embedded: boolean; primary_genre: string | null; genre_buckets: string[] }>(
      sql`select f.id, f.sitelinks, f.primary_genre, f.genre_buckets, exists (select 1 from film_embedding e where e.film_id = f.id) as embedded from film f where f.id = any(${`{${ids.join(',')}}`}::text[])`,
    );
    const byId = new Map(rows.rows.map((r) => [r.id, r]));
    expect(ids.every((id) => byId.get(id)!.embedded && byId.get(id)!.genre_buckets.includes('drama'))).toBe(true);
    const primary = ids.filter((id) => byId.get(id)!.primary_genre === 'drama');
    const primaryInCatalog = (await h.db.execute(sql`select f.id from film f join film_embedding e on e.film_id = f.id where f.primary_genre = 'drama'`)).rows.length;
    // The fixture has fewer than 24 primary-drama films, so all of them lead and the bucket fills the rest.
    expect(primary).toHaveLength(primaryInCatalog);
    expect(ids.slice(0, primary.length)).toEqual(primary);
    const fill = ids.slice(primary.length);
    expect(fill.length).toBeGreaterThan(0);
    for (const part of [primary, fill]) {
      const links = part.map((id) => byId.get(id)!.sitelinks);
      expect(links).toEqual([...links].sort((a, b) => b - a));
    }
  });

  it('reads the other films of a genre bucket only while its primary-genre films leave the pack short', async () => {
    // The fixture has no genre with 24 primary-genre films, so a pack sized to its primary-genre
    // films stands in for a full one; the full catalogue's counts are checked on a copy of it.
    const primaryOf = async (ids: readonly string[], g: string) => {
      const res = await h.db.execute<{ id: string }>(sql`select id from film where primary_genre = ${g} and id = any(${`{${ids.join(',')}}`}::text[])`);
      const primary = new Set(res.rows.map((r) => r.id));
      return ids.filter((id) => primary.has(id));
    };
    let checked = 0;
    for (const g of GENRE_THEME_IDS.filter((id) => id !== 'animation')) {
      const pack = await themePack(h.db, g, NO_RULE);
      const primary = await primaryOf(pack, g);
      expect(pack.slice(0, primary.length), g).toEqual(primary);
      if (primary.length === 0 || primary.length === pack.length) continue;
      checked++;
      expect(await themePack(h.db, g, NO_RULE, {}, primary.length), g).toEqual(primary);
      expect(await themePack(h.db, g, NO_RULE, {}, primary.length + 1), g).toEqual(pack.slice(0, primary.length + 1));
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("gives a child's pack only kids-safe films, or offers no pack", async () => {
    const rule = minorRule({ birthYear: 2016, refYear: 2026 });
    const offers = themeOffers(await rt.themeCounts(NO_RULE), await rt.themeCounts(rule));
    const drama = offers.find((o) => o.id === 'drama')!;
    const ids = await themePack(h.db, 'drama', rule);
    if (drama.pack) {
      const { films } = await loadCatalog(h.db, { effective: true });
      for (const id of ids) expect(childOk(films.find((f) => f.id === id)!, rule.childAge!)).toBe(true);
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

describe('one film per series or franchise', () => {
  /** Gives films a shared series or franchise for one test, then puts the stored values back. */
  const sharing = async (column: 'series_qid' | 'franchise_qid', ids: readonly string[], run: () => Promise<void>) => {
    const before = await h.db.execute<{ id: string; v: string | null }>(sql`select id, ${sql.raw(column)} as v from film where id = any(${`{${ids.join(',')}}`}::text[])`);
    await h.db.execute(sql`update film set ${sql.raw(column)} = 'Q999999001' where id = any(${`{${ids.join(',')}}`}::text[])`);
    try {
      await run();
    } finally {
      for (const r of before.rows) await h.db.execute(sql`update film set ${sql.raw(column)} = ${r.v} where id = ${r.id}`);
    }
  };

  it('keeps only the first film of a shared series or franchise in a pack', async () => {
    const pack = await themePack(h.db, 'drama', NO_RULE);
    await sharing('series_qid', [pack[1]!, pack[3]!], async () => {
      const capped = await themePack(h.db, 'drama', NO_RULE);
      expect(capped).toContain(pack[1]);
      expect(capped).not.toContain(pack[3]);
    });
    await sharing('franchise_qid', [pack[0]!, pack[2]!], async () => {
      const capped = await themePack(h.db, 'drama', NO_RULE);
      expect(capped).toContain(pack[0]);
      expect(capped).not.toContain(pack[2]);
    });
    expect(await themePack(h.db, 'drama', NO_RULE)).toEqual(pack);
  });

  it('keeps only the first film of a shared series in the Taste list', async () => {
    const list = (await onboardingFilms(h.db)).map((f) => f.id);
    await sharing('series_qid', [list[0]!, list[4]!], async () => {
      const capped = (await onboardingFilms(h.db)).map((f) => f.id);
      expect(capped[0]).toBe(list[0]);
      expect(capped).not.toContain(list[4]);
      expect(capped.length).toBe(list.length);
    });
  });
});

describe('the Animation pack', () => {
  const familyOf = async () => {
    const { films } = await loadCatalog(h.db, { effective: true });
    return (id: string) => familyFilm(films.find((f) => f.id === id)!);
  };

  it('takes the animation bucket, whatever the primary genre', async () => {
    const other = (await h.db.execute<{ id: string }>(sql`select f.id from film f join film_embedding e on e.film_id = f.id where not ('animation' = any(f.genre_buckets)) order by f.sitelinks desc limit 1`)).rows[0]!.id;
    expect(await themePack(h.db, 'animation', NO_RULE)).not.toContain(other);
    await h.db.execute(sql`update film set genre_buckets = array_append(genre_buckets, 'animation') where id = ${other}`);
    try {
      expect(await themePack(h.db, 'animation', NO_RULE)).toContain(other);
    } finally {
      await h.db.execute(sql`update film set genre_buckets = array_remove(genre_buckets, 'animation') where id = ${other}`);
    }
  });

  it('holds family films only when Kids is the only company answer, and puts them first when Kids is one of several', async () => {
    const family = await familyOf();
    const all = await themePack(h.db, 'animation', NO_RULE);
    const only = await themePack(h.db, 'animation', NO_RULE, { watchWith: ['kids'] });
    const first = await themePack(h.db, 'animation', NO_RULE, { watchWith: ['partner', 'kids'] });
    expect(all.some((id) => !family(id))).toBe(true);
    expect(only.length).toBeGreaterThan(0);
    expect(only.every(family)).toBe(true);
    expect([...first].sort()).toEqual([...all].sort());
    expect(first.slice(0, only.length)).toEqual(only);
    expect(first.slice(only.length).some(family)).toBe(false);
    // Without Kids the order is the bucket's.
    expect(await themePack(h.db, 'animation', NO_RULE, { watchWith: ['partner'] })).toEqual(all);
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
    const withoutCrime = await themePack(h.db, 'drama', NO_RULE, { neverGenres: ['crime'] });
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
