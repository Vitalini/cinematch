import { and, eq, getTableColumns, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { film, filmMood, titleOverride, tvSeries, type TitleKind } from '../db/schema.ts';

/**
 * Admin edits and hides, applied on read. Each fragment is a subquery that returns the source
 * table's columns under their usual names with the override applied, plus `hidden` and `edited`,
 * so a query keeps its alias (`f`, `m`) and its SQL. The evaluation reads the raw tables instead.
 */

type Override = typeof titleOverride.$inferSelect;
export type OverrideFields = Pick<Override, 'title' | 'year' | 'runtimeMin' | 'genreBuckets' | 'tone' | 'pace' | 'intensity' | 'complexity' | 'hidden'>;
export const OVERRIDE_FIELDS = ['title', 'year', 'runtimeMin', 'genreBuckets', 'tone', 'pace', 'intensity', 'complexity'] as const;
export type OverrideField = (typeof OVERRIDE_FIELDS)[number];

const columnsOf = (table: typeof film | typeof filmMood | typeof tvSeries) => Object.values(getTableColumns(table)).map((c) => c.name);

/** `edited`: any field overridden (a hide alone is not an edit). */
const EDITED = `(o.title is not null or o.year is not null or o.runtime_min is not null or o.genre_buckets is not null
  or o.tone is not null or o.pace is not null or o.intensity is not null or o.complexity is not null)`;

function fragment(source: string, kind: TitleKind, columns: string[], replaced: Record<string, string>): SQL {
  const list = columns.map((c) => (replaced[c] ? `${replaced[c]} as ${c}` : `s.${c}`)).join(', ');
  return sql.raw(`(select ${list}, coalesce(o.hidden, false) as hidden, coalesce(${EDITED}, false) as edited
    from ${source} s left join title_override o on o.kind = '${kind}' and o.title_id = s.${source === 'film_mood' ? 'film_id' : 'id'})`);
}

const genreOverride = { genre_buckets: 'coalesce(o.genre_buckets, s.genre_buckets)', primary_genre: 'coalesce(o.genre_buckets[1], s.primary_genre)' };

/** `film` with title, year, runtime and genres overridden; the primary genre follows the first overridden genre, and overridden genres stand alone, without the kinds of the source. */
export const filmEffective = fragment('film', 'film', columnsOf(film), {
  title: 'coalesce(o.title, s.title)',
  year: 'coalesce(o.year, s.year)',
  runtime_min: 'coalesce(o.runtime_min, s.runtime_min)',
  ...genreOverride,
  kind_buckets: 'case when o.genre_buckets is null then s.kind_buckets end',
  lead_kinds: 'case when o.genre_buckets is null then s.lead_kinds end',
});

/** `film_mood` with each axis overridden on its own; the mood fits stay as derived. */
export const moodEffective = fragment('film_mood', 'film', columnsOf(filmMood), {
  tone: 'coalesce(o.tone, s.tone)',
  pace: 'coalesce(o.pace, s.pace)',
  intensity: 'coalesce(o.intensity, s.intensity)',
  complexity: 'coalesce(o.complexity, s.complexity)',
});

/** `tv_series` with title, start year, episode runtime and genres overridden. */
export const seriesEffective = fragment('tv_series', 'series', columnsOf(tvSeries), {
  title: 'coalesce(o.title, s.title)',
  start_year: 'coalesce(o.year, s.start_year)',
  episode_runtime_min: 'coalesce(o.runtime_min, s.episode_runtime_min)',
  ...genreOverride,
});

type SeriesRow = typeof tvSeries.$inferSelect;

/** A series row with its override applied, for the typed reads of `tv_series`. */
export function applySeriesOverride(s: SeriesRow, o: Override | null): SeriesRow & { hidden: boolean } {
  if (!o) return { ...s, hidden: false };
  return {
    ...s,
    title: o.title ?? s.title,
    startYear: o.year ?? s.startYear,
    episodeRuntimeMin: o.runtimeMin ?? s.episodeRuntimeMin,
    genreBuckets: o.genreBuckets ?? s.genreBuckets,
    primaryGenre: o.genreBuckets?.[0] ?? s.primaryGenre,
    hidden: o.hidden,
  };
}

/** The join condition of `tv_series` to its override, for the typed queries. */
export const seriesOverrideJoin = and(eq(titleOverride.kind, 'series'), eq(titleOverride.titleId, tvSeries.id));

const key = (kind: TitleKind, id: string) => and(eq(titleOverride.kind, kind), eq(titleOverride.titleId, id));

export async function readOverride(db: Db, kind: TitleKind, id: string): Promise<Override | null> {
  const [row] = await db.select().from(titleOverride).where(key(kind, id));
  return row ?? null;
}

/**
 * Sets the given fields of a title's override; `null` resets a field to its source value. A row
 * left with nothing overridden and not hidden is deleted.
 */
export async function writeOverride(db: Db, kind: TitleKind, id: string, patch: Partial<OverrideFields>): Promise<Override | null> {
  const set = { ...patch, updatedAt: sql`now()` };
  await db
    .insert(titleOverride)
    .values({ kind, titleId: id, ...patch })
    .onConflictDoUpdate({ target: [titleOverride.kind, titleOverride.titleId], set });
  const row = await readOverride(db, kind, id);
  if (row && !row.hidden && OVERRIDE_FIELDS.every((f) => row[f] == null)) {
    await resetOverride(db, kind, id);
    return null;
  }
  return row;
}

/** Removes every edit and the hide of a title. */
export async function resetOverride(db: Db, kind: TitleKind, id: string): Promise<void> {
  await db.delete(titleOverride).where(key(kind, id));
}
