import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { titleOverride, tvSeries, tvSeriesWatch } from '../db/schema.ts';
import { ANIMATED_CLASSES, MINISERIES_CLASS } from '../data/wikidata/series-classes.ts';
import { mainGenreFirst } from './genre-order.ts';
import { applySeriesOverride, seriesOverrideJoin } from './overrides.ts';
import { wikipediaUrl } from './wikipedia-url.ts';

/** Episodes assumed per season when Wikidata has a season count but no episode count. */
export const EPISODES_PER_SEASON = 10;
/** Episode runtimes assumed when Wikidata has none, in minutes. */
export const DEFAULT_RUNTIME = { animation: 22, comedy: 25, other: 45 } as const;

/** What a card shows about a series. Counts carry a flag when they are a default, not a Wikidata fact. */
export interface SeriesView {
  id: string;
  title: string;
  startYear: number | null;
  endYear: number | null;
  /** Genre buckets, the primary genre first. */
  genres: string[];
  primaryGenre: string | null;
  /** Known seasons; a miniseries without a count has one. Null when unknown. */
  seasons: number | null;
  /** Known episodes, or seasons × EPISODES_PER_SEASON. Null when neither is known. */
  episodes: number | null;
  episodesEstimated: boolean;
  episodeRuntimeMin: number;
  runtimeEstimated: boolean;
  excerpt: string | null;
  wikipediaUrl: string | null;
}

type SeriesRow = typeof tvSeries.$inferSelect;

/** Applies the fallbacks to the raw catalog row. A changed default needs no rebuild. */
export function toSeriesView(r: SeriesRow): SeriesView {
  const animated = r.classes.some((c) => ANIMATED_CLASSES.includes(c)) || r.genreBuckets.includes('animation');
  const seasons = r.seasons ?? (r.classes.includes(MINISERIES_CLASS) ? 1 : null);
  const episodes = r.episodes ?? (seasons != null ? seasons * EPISODES_PER_SEASON : null);
  const runtime = r.episodeRuntimeMin ?? (animated ? DEFAULT_RUNTIME.animation : r.genreBuckets.includes('comedy') ? DEFAULT_RUNTIME.comedy : DEFAULT_RUNTIME.other);
  const genres = mainGenreFirst(r.primaryGenre, r.genreBuckets);
  return {
    id: r.id,
    title: r.title,
    startYear: r.startYear,
    endYear: r.endYear,
    genres,
    primaryGenre: r.primaryGenre,
    seasons,
    episodes,
    episodesEstimated: r.episodes == null && episodes != null,
    episodeRuntimeMin: runtime,
    runtimeEstimated: r.episodeRuntimeMin == null,
    excerpt: r.description,
    wikipediaUrl: r.enwikiTitle ? wikipediaUrl(r.enwikiTitle) : null,
  };
}

/** Series views in the order of `ids`; unknown ids are left out. */
export async function seriesViews(db: Db, ids: readonly string[]): Promise<SeriesView[]> {
  if (ids.length === 0) return [];
  const rows = await db.select().from(tvSeries).leftJoin(titleOverride, seriesOverrideJoin).where(inArray(tvSeries.id, [...ids]));
  const byId = new Map(rows.map((r) => [r.tv_series.id, toSeriesView(applySeriesOverride(r.tv_series, r.title_override))]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export interface SeriesTime {
  episodesSeen: number | null;
  minutes: number | null;
  /** True when the episode count or the runtime is a default. */
  estimated: boolean;
}

/** Episodes seen × episode runtime; seasons are taken as equally long. Null when the episode count is unknown. */
export function seriesTime(s: Pick<SeriesView, 'seasons' | 'episodes' | 'episodesEstimated' | 'episodeRuntimeMin' | 'runtimeEstimated'>, seasonsSeen: number | null): SeriesTime {
  if (s.episodes == null) return { episodesSeen: null, minutes: null, estimated: false };
  const episodesSeen = seasonsSeen == null || s.seasons == null ? s.episodes : Math.round((s.episodes * Math.min(seasonsSeen, s.seasons)) / s.seasons);
  return { episodesSeen, minutes: episodesSeen * s.episodeRuntimeMin, estimated: s.episodesEstimated || s.runtimeEstimated };
}

const qid = z.string().regex(/^Q\d+$/, 'expected a Wikidata QID');

export const watchBody = z
  .object({
    seriesId: qid,
    /** Seasons seen, or "full". Absent keeps the stored progress, or marks a new row as seen in full. */
    seasonsSeen: z.union([z.number().int().min(1).max(1000), z.literal('full')]).optional(),
    /** A 1-10 rating; null clears it. */
    rating: z.number().int().min(1).max(10).nullable().optional(),
  })
  .strict();
export type WatchBody = z.infer<typeof watchBody>;

export const unwatchBody = z.object({ seriesId: qid }).strict();

export interface WatchState {
  seriesId: string;
  seasonsSeen: number | null;
  full: boolean;
  rating: number | null;
  episodesSeen: number | null;
  minutes: number | null;
  estimated: boolean;
}

/** The series a mark is for, or what is wrong with the mark: a number of seasons needs a known season count. */
export async function watchedView(db: Db, body: WatchBody): Promise<SeriesView | 'unknown_series' | 'unknown_seasons'> {
  const [view] = await seriesViews(db, [body.seriesId]);
  if (!view) return 'unknown_series';
  return typeof body.seasonsSeen === 'number' && view.seasons == null ? 'unknown_seasons' : view;
}

/**
 * Stores what a profile has watched of the series `view` (see `watchedView`). A number of seasons
 * at or above the season count is stored as seen in full.
 */
export async function setWatch(db: Db, profileId: string, body: WatchBody, view: SeriesView): Promise<WatchState> {
  const key = and(eq(tvSeriesWatch.profileId, profileId), eq(tvSeriesWatch.seriesId, body.seriesId));
  const [current] = await db.select().from(tvSeriesWatch).where(key);

  let seasonsSeen: number | null;
  if (body.seasonsSeen === undefined) seasonsSeen = current ? current.seasonsSeen : null;
  else if (body.seasonsSeen === 'full') seasonsSeen = null;
  else seasonsSeen = view.seasons != null && body.seasonsSeen >= view.seasons ? null : body.seasonsSeen;
  const rating = body.rating === undefined ? (current?.rating ?? null) : body.rating;

  await db
    .insert(tvSeriesWatch)
    .values({ profileId, seriesId: body.seriesId, seasonsSeen, rating })
    .onConflictDoUpdate({ target: [tvSeriesWatch.profileId, tvSeriesWatch.seriesId], set: { seasonsSeen, rating, updatedAt: sql`now()` } });
  return { seriesId: body.seriesId, seasonsSeen, full: seasonsSeen == null, rating, ...seriesTime(view, seasonsSeen) };
}

export async function removeWatch(db: Db, profileId: string, seriesId: string): Promise<boolean> {
  const gone = await db
    .delete(tvSeriesWatch)
    .where(and(eq(tvSeriesWatch.profileId, profileId), eq(tvSeriesWatch.seriesId, seriesId)))
    .returning({ id: tvSeriesWatch.seriesId });
  return gone.length > 0;
}

export type SeriesSeen = 'none' | 'partial' | 'full';
export interface SeriesState {
  seen: SeriesSeen;
  seasonsSeen: number | null;
  rating: number | null;
}

export const UNSEEN_SERIES: SeriesState = { seen: 'none', seasonsSeen: null, rating: null };

/** The watch state of each series in `ids` for a profile. */
export async function seriesStates(db: Db, profileId: string, ids: readonly string[]): Promise<Map<string, SeriesState>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(tvSeriesWatch)
    .where(and(eq(tvSeriesWatch.profileId, profileId), inArray(tvSeriesWatch.seriesId, [...ids])));
  return new Map(rows.map((r) => [r.seriesId, { seen: r.seasonsSeen == null ? 'full' : 'partial', seasonsSeen: r.seasonsSeen, rating: r.rating }]));
}

export interface SeriesEntry {
  series: SeriesView;
  seasonsSeen: number | null;
  full: boolean;
  rating: number | null;
  /** ISO time of the first mark. */
  at: string;
}

/** The series a profile has watched, the newest mark first. */
export async function watchedSeries(db: Db, profileId: string): Promise<SeriesEntry[]> {
  const rows = await db.select().from(tvSeriesWatch).where(eq(tvSeriesWatch.profileId, profileId)).orderBy(desc(tvSeriesWatch.markedAt), tvSeriesWatch.seriesId);
  const views = new Map((await seriesViews(db, rows.map((r) => r.seriesId))).map((v) => [v.id, v]));
  return rows.flatMap((r) => {
    const series = views.get(r.seriesId);
    return series ? [{ series, seasonsSeen: r.seasonsSeen, full: r.seasonsSeen == null, rating: r.rating, at: r.markedAt.toISOString() }] : [];
  });
}
