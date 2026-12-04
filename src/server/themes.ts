import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import type { Suitability } from '../engine/age.ts';
import type { EraId } from '../engine/types.ts';
import type { AboutYou } from './about-answers.ts';
import { suitabilitySql, textArray, withoutNeverSql } from './candidates.ts';
import { onePerGroup, type GroupedFilm } from './films.ts';
import { filmEffective, moodEffective, seriesEffective } from './overrides.ts';
import { LOVED_MIN_RATING, RATED_KINDS } from './rating.ts';
import { DECADES, GENRE_THEME_IDS, type DecadeId, type ThemeId } from './theme-ids.ts';

export type { ThemeId } from './theme-ids.ts';

/**
 * Themes: rules over catalog facts, each with a pack of its best-known films and two badges
 * (rated 10, loved 10) counted from ratings when they are read. Nothing about them is stored.
 */

/** A theme with fewer catalog titles is hidden: its pack and its badges. A minor's pack needs as many suitable films. */
export const MIN_THEME_TITLES = 10;
/** Films in one pack, the best-known first. */
export const PACK_SIZE = 24;
/** Titles a badge needs. */
export const BADGE_GOAL = 10;

/** The film themes, as conditions on the effective film row `f`. Each has a pack. */
const FILM_THEMES: ReadonlyArray<{ id: ThemeId; rule: SQL }> = [
  ...GENRE_THEME_IDS.map((g) => ({ id: g, rule: sql`${g} = any(f.genre_buckets)` })),
  { id: 'classics', rule: sql`f.year < 1970` },
  ...DECADES.map((d) => ({ id: `${d}s` as DecadeId, rule: sql`f.year between ${d} and ${d + 9}` })),
  { id: 'franchise', rule: sql`(f.series_qid is not null or f.franchise_qid is not null)` },
];
const filmTheme = new Map(FILM_THEMES.map((t) => [t.id, t]));

/** Every theme in display order. `series` counts rated TV series and has no pack. */
export const THEME_IDS: readonly ThemeId[] = [...FILM_THEMES.map((t) => t.id), 'series'];
export const isThemeId = (id: string): id is ThemeId => (THEME_IDS as readonly string[]).includes(id);

/** Titles per theme: visible, embedded films that pass a suitability rule, and visible series. */
export type ThemeCounts = ReadonlyMap<ThemeId, number>;

/** One `count(*) filter` column per film theme, named `<prefix><index>`. */
const perTheme = (prefix: string, where: (rule: SQL) => SQL) => sql.join(FILM_THEMES.map((t, i) => sql`count(*) filter (where ${where(t.rule)})::int as ${sql.raw(`${prefix}${i}`)}`), sql`, `);

/** Counts the titles of every theme. The runtime caches the result per rule until the catalog changes. */
export async function themeCounts(db: Db, rule: Suitability): Promise<ThemeCounts> {
  const [films, series] = await Promise.all([
    db.execute<Record<string, number>>(sql`
      select ${perTheme('t', (r) => r)} from ${filmEffective} f join film_embedding e on e.film_id = f.id left join ${moodEffective} m on m.film_id = f.id
      where not f.hidden and ${suitabilitySql(rule)}`),
    db.execute<{ n: number }>(sql`select count(*)::int as n from ${seriesEffective} s where not s.hidden`),
  ]);
  const row = films.rows[0] ?? {};
  return new Map<ThemeId, number>([...FILM_THEMES.map((t, i): [ThemeId, number] => [t.id, row[`t${i}`] ?? 0]), ['series', series.rows[0]?.n ?? 0]]);
}

export interface ThemeOffer {
  id: ThemeId;
  /** The pack can be loaded: a film theme with enough films that pass the viewer's rule. */
  pack: boolean;
}

/** The visible themes, from the catalog counts, and whether each offers a pack under the viewer's counts. */
export function themeOffers(catalog: ThemeCounts, viewer: ThemeCounts): ThemeOffer[] {
  return visibleThemes(catalog).map((id) => ({ id, pack: filmTheme.has(id) && (viewer.get(id) ?? 0) >= MIN_THEME_TITLES }));
}

export const visibleThemes = (catalog: ThemeCounts): ThemeId[] => THEME_IDS.filter((id) => (catalog.get(id) ?? 0) >= MIN_THEME_TITLES);

/** The decade themes of each era the viewer can like. */
const ERA_THEMES: Readonly<Record<EraId, readonly ThemeId[]>> = {
  classics: ['classics'],
  '1970s_80s': ['1970s', '1980s'],
  '1990s_2000s': ['1990s', '2000s'],
  '2010s_now': ['2010s', '2020s'],
};

/**
 * The themes in the order the answers ask for: loved genres in the viewer's order, then the themes
 * of the liked eras, then the rest in registry order. Never genres are not offered.
 */
export function orderThemes<T extends { id: ThemeId }>(themes: readonly T[], about: AboutYou | null): T[] {
  if (!about) return [...themes];
  const never = new Set<ThemeId>(about.neverGenres);
  const first: ThemeId[] = [...about.lovedGenres, ...about.eras.flatMap((e) => ERA_THEMES[e])];
  const rank = (id: ThemeId) => (first.includes(id) ? first.indexOf(id) : first.length);
  return themes.filter((th) => !never.has(th.id)).sort((a, b) => rank(a.id) - rank(b.id));
}

/** Rows read per tier of a pack: enough to fill it after one film per series or franchise. */
const TIER_ROWS = 200;
/** A film made for children or families (the With-kids rule's signal). */
const FAMILY_SQL = sql`coalesce(${suitabilitySql({ kids: true, childAge: null, teenAge: null })}, false)`;

/**
 * The tiers of a theme's pack, in order. A genre: its films with that primary genre, then the
 * other films of its bucket. Animation is a format, so its pack is the bucket; with Kids among the
 * company answers its family films come first. Other themes: their rule.
 */
function packTiers(id: ThemeId, rule: SQL, family: 'only' | 'first' | null): SQL[] {
  if (id === 'animation') return family === 'first' ? [sql`${rule} and ${FAMILY_SQL}`, sql`${rule} and not ${FAMILY_SQL}`] : [rule];
  if (!(GENRE_THEME_IDS as readonly ThemeId[]).includes(id)) return [rule];
  return [sql`f.primary_genre = ${id}`, sql`${rule} and f.primary_genre is distinct from ${id}`];
}
/**
 * The ids of a film theme's pack, up to `size` (`PACK_SIZE`): visible, embedded films that pass the rule
 * and have none of the never genres, tier by tier (`packTiers`), each tier by sitelinks, then
 * popularity, then id. A later tier is read only while the pack is not full. A film that shares a
 * series or a franchise with a film already in the pack is left out. With Kids as the only company
 * answer, the Animation pack holds family films only.
 */
export async function themePack(db: Db, id: ThemeId, rule: Suitability, about: Partial<Pick<AboutYou, 'neverGenres' | 'watchWith'>> = {}, size = PACK_SIZE): Promise<string[]> {
  const theme = filmTheme.get(id);
  if (!theme) return [];
  const kids = about.watchWith?.includes('kids') === true;
  const family = !kids ? null : about.watchWith!.length === 1 ? 'only' : 'first';
  const base = sql`not f.hidden and ${suitabilitySql(id === 'animation' && family === 'only' ? { ...rule, kids: true } : rule)} and ${withoutNeverSql(about.neverGenres)}`;
  const pack = onePerGroup();
  for (const tier of packTiers(id, theme.rule, family)) {
    if (pack.ids.length >= size) break;
    const res = await db.execute<GroupedFilm>(sql`
      select f.id, f.series_qid, f.franchise_qid from ${filmEffective} f join film_embedding e on e.film_id = f.id left join ${moodEffective} m on m.film_id = f.id
      where ${base} and ${tier}
      order by f.sitelinks desc, f.pop_pct desc nulls last, substring(f.id from 2)::bigint
      limit ${TIER_ROWS}`);
    pack.add(res.rows, size);
  }
  return pack.ids;
}

export interface Badge {
  themeId: ThemeId;
  kind: 'rated' | 'loved';
  /** Titles so far; it can pass the goal. */
  count: number;
  goal: number;
  earned: boolean;
}

/**
 * Progress of the two badges of each given theme, counted from the profile's latest film reactions
 * (rated: love, seen or dislike; loved: love) and its series ratings (rated: any; loved: 8 or more).
 */
export async function badgeProgress(db: Db, profileId: string, themes: readonly ThemeId[]): Promise<Badge[]> {
  const rated = sql`l.kind = any(${textArray(RATED_KINDS)})`;
  const [films, series] = await Promise.all([
    db.execute<Record<string, number>>(sql`
      with l as (
        select distinct on (film_id) film_id, kind from reaction where profile_id = ${profileId}
        order by film_id, created_at desc, id desc
      )
      select ${perTheme('r', (r) => sql`${rated} and ${r}`)}, ${perTheme('l', (r) => sql`l.kind = 'love' and ${r}`)}
      from l join ${filmEffective} f on f.id = l.film_id`),
    db.execute<{ rated: number; loved: number }>(sql`
      select count(*) filter (where rating is not null)::int as rated, count(*) filter (where rating >= ${LOVED_MIN_RATING})::int as loved
      from tv_series_watch where profile_id = ${profileId}`),
  ]);
  const row = films.rows[0] ?? {};
  const counts = new Map<ThemeId, { rated: number; loved: number }>(FILM_THEMES.map((t, i) => [t.id, { rated: row[`r${i}`] ?? 0, loved: row[`l${i}`] ?? 0 }]));
  counts.set('series', series.rows[0] ?? { rated: 0, loved: 0 });
  return themes.flatMap((themeId) =>
    (['rated', 'loved'] as const).map((kind) => {
      const count = counts.get(themeId)![kind];
      return { themeId, kind, count, goal: BADGE_GOAL, earned: count >= BADGE_GOAL };
    }),
  );
}
