import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import type { ReactionKind } from '../db/schema.ts';
import { titleOverride, tvSeries, tvSeriesWatch } from '../db/schema.ts';
import { textArray } from './candidates.ts';
import { applySeriesOverride, filmEffective, seriesOverrideJoin } from './overrides.ts';
import { seriesTime, toSeriesView } from './series.ts';

/** Seen films a profile needs before the favourites show. */
export const MIN_FOR_FAVOURITES = 5;
/** Rated films a genre or a person needs to rank by rating, so one 10/10 film does not top the list. */
export const MIN_RATED = 3;
/** Seen films a person needs to rank by count. */
export const MIN_PERSON_FILMS = 2;
const TOP = 5;
const TIMELINE_MONTHS = 12;
const SEEN_KINDS: readonly ReactionKind[] = ['seen', 'love', 'dislike'];

/** One film of the profile: its latest reaction and the catalog facts the stats read. */
export interface StatsRow {
  filmId: string;
  kind: ReactionKind;
  rating: number | null;
  /** The first time the film was marked seen, loved or disliked; null when it never was. */
  seenAt: Date | null;
  runtimeMin: number | null;
  year: number | null;
  genres: readonly string[];
  directors: readonly string[];
  cast: readonly string[];
}

/** One watched series: its watch row and the time it adds. Directors are not stored for series. */
export interface SeriesStatsRow {
  seriesId: string;
  rating: number | null;
  /** When the series was first marked. */
  seenAt: Date;
  startYear: number | null;
  genres: readonly string[];
  cast: readonly string[];
  episodesSeen: number | null;
  minutes: number | null;
  estimated: boolean;
}

export interface Favourite {
  films: number;
  rated: number;
  /** The mean rating, one decimal, or null when no film is rated. */
  average: number | null;
}
export type GenreFavourite = Favourite & { genre: string };
export type PersonFavourite = Favourite & { id: string; name: string };
export interface Ranked<T> {
  byCount: T[];
  byRating: T[];
}

export interface Stats {
  seen: { films: number; series: number; episodes: number };
  time: {
    filmMinutes: number;
    filmsMissingRuntime: number;
    seriesMinutes: number;
    /** Watched series whose episode count is unknown, so their time is too. */
    seriesMissingTime: number;
    totalMinutes: number;
    /** True when any series time uses a default episode count or runtime. */
    estimated: boolean;
  };
  ratings: { average: number | null; rated: number; histogram: number[] };
  genres: Ranked<GenreFavourite>;
  directors: Ranked<PersonFavourite>;
  actors: Ranked<PersonFavourite>;
  decades: Array<{ decade: number; films: number }>;
  unknownYear: number;
  timeline: Array<{ month: string; films: number }>;
  timelineEarlier: number;
  lowData: boolean;
  minimums: { favourites: number; rated: number; personFilms: number };
}

/** Rounds half up to one decimal. Sums of whole ratings keep the half exact. */
const oneDecimal = (sum: number, n: number) => Math.round((sum * 10) / n) / 10;

type Tally = { films: number; rated: number; sum: number };

function tally<K>(rows: readonly StatsRow[], keysOf: (r: StatsRow) => readonly K[]): Map<K, Tally> {
  const out = new Map<K, Tally>();
  for (const r of rows) {
    for (const k of new Set(keysOf(r))) {
      const t = out.get(k) ?? { films: 0, rated: 0, sum: 0 };
      t.films++;
      if (r.rating != null) {
        t.rated++;
        t.sum += r.rating;
      }
      out.set(k, t);
    }
  }
  return out;
}

/** The two top-five lists of a tally: by films seen, and by average rating among those rated often enough. */
function rank<T extends Favourite>(entries: Array<{ item: T; exact: number | null; label: string }>, minFilms: number): Ranked<T> {
  const byLabel = (a: { label: string }, b: { label: string }) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
  const byCount = entries
    .filter((e) => e.item.films >= minFilms)
    .sort((a, b) => b.item.films - a.item.films || (b.exact ?? -1) - (a.exact ?? -1) || byLabel(a, b))
    .slice(0, TOP)
    .map((e) => e.item);
  const byRating = entries
    .filter((e) => e.item.rated >= MIN_RATED)
    .sort((a, b) => b.exact! - a.exact! || b.item.rated - a.item.rated || byLabel(a, b))
    .slice(0, TOP)
    .map((e) => e.item);
  return { byCount, byRating };
}

const favourite = (t: Tally): Favourite => ({ films: t.films, rated: t.rated, average: t.rated ? oneDecimal(t.sum, t.rated) : null });

function people(rows: readonly StatsRow[], keysOf: (r: StatsRow) => readonly string[], names: ReadonlyMap<string, string>): Ranked<PersonFavourite> {
  const entries = [...tally(rows, keysOf)].flatMap(([id, t]) => {
    const name = names.get(id);
    return name ? [{ item: { id, name, ...favourite(t) }, exact: t.rated ? t.sum / t.rated : null, label: name }] : [];
  });
  return rank(entries, MIN_PERSON_FILMS);
}

const monthOf = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

/** A watched series as a seen title for the lists that span films and series. */
const seriesAsTitle = (s: SeriesStatsRow): StatsRow => ({
  filmId: s.seriesId,
  kind: 'seen',
  rating: s.rating,
  seenAt: s.seenAt,
  runtimeMin: null,
  year: s.startYear,
  genres: s.genres,
  directors: [],
  cast: s.cast,
});

/**
 * Every number of the Stats screen, from the latest reaction per film and the watched series of one
 * profile. Ratings, genres, actors, decades and the timeline span films and series; directors are films only.
 * All times are UTC.
 */
export function computeStats(rows: readonly StatsRow[], names: ReadonlyMap<string, string>, now: Date, series: readonly SeriesStatsRow[] = []): Stats {
  const films = rows.filter((r) => SEEN_KINDS.includes(r.kind));
  const seen = [...films, ...series.map(seriesAsTitle)];
  const rated = seen.filter((r) => r.rating != null);
  const histogram = Array.from({ length: 10 }, (_, i) => rated.filter((r) => r.rating === i + 1).length);
  const ratingSum = rated.reduce((s, r) => s + r.rating!, 0);

  const genreEntries = [...tally(seen, (r) => r.genres)].map(([genre, t]) => ({ item: { genre, ...favourite(t) }, exact: t.rated ? t.sum / t.rated : null, label: genre }));

  const decadeCounts = new Map<number, number>();
  for (const r of seen) {
    if (r.year == null) continue;
    const decade = Math.floor(r.year / 10) * 10;
    decadeCounts.set(decade, (decadeCounts.get(decade) ?? 0) + 1);
  }

  const months = Array.from({ length: TIMELINE_MONTHS }, (_, i) => monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (TIMELINE_MONTHS - 1 - i), 1))));
  const windowStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (TIMELINE_MONTHS - 1), 1);
  const perMonth = new Map(months.map((m) => [m, 0]));
  let timelineEarlier = 0;
  for (const r of seen) {
    if (!r.seenAt) continue;
    if (r.seenAt.getTime() < windowStart) timelineEarlier++;
    else {
      const m = monthOf(r.seenAt);
      if (perMonth.has(m)) perMonth.set(m, perMonth.get(m)! + 1);
    }
  }

  const filmMinutes = films.reduce((s, r) => s + (r.runtimeMin ?? 0), 0);
  const seriesMinutes = series.reduce((s, r) => s + (r.minutes ?? 0), 0);
  return {
    seen: { films: films.length, series: series.length, episodes: series.reduce((s, r) => s + (r.episodesSeen ?? 0), 0) },
    time: {
      filmMinutes,
      filmsMissingRuntime: films.filter((r) => r.runtimeMin == null).length,
      seriesMinutes,
      seriesMissingTime: series.filter((r) => r.minutes == null).length,
      totalMinutes: filmMinutes + seriesMinutes,
      estimated: series.some((r) => r.estimated),
    },
    ratings: { average: rated.length ? oneDecimal(ratingSum, rated.length) : null, rated: rated.length, histogram },
    genres: rank(genreEntries, 1),
    directors: people(films, (r) => r.directors, names),
    actors: people(seen, (r) => r.cast, names),
    decades: [...decadeCounts].sort(([a], [b]) => a - b).map(([decade, films]) => ({ decade, films })),
    unknownYear: seen.filter((r) => r.year == null).length,
    timeline: months.map((month) => ({ month, films: perMonth.get(month)! })),
    timelineEarlier,
    lowData: seen.length < MIN_FOR_FAVOURITES,
    minimums: { favourites: MIN_FOR_FAVOURITES, rated: MIN_RATED, personFilms: MIN_PERSON_FILMS },
  };
}

type Row = {
  film_id: string;
  kind: ReactionKind;
  rating: number | null;
  seen_at: string | Date | null;
  runtime_min: number | null;
  year: number | null;
  genre_buckets: string[];
  director_qids: string[];
  cast_qids: string[];
};

async function loadSeriesRows(db: Db, profileId: string): Promise<SeriesStatsRow[]> {
  const rows = await db
    .select()
    .from(tvSeriesWatch)
    .innerJoin(tvSeries, eq(tvSeries.id, tvSeriesWatch.seriesId))
    .leftJoin(titleOverride, seriesOverrideJoin)
    .where(eq(tvSeriesWatch.profileId, profileId));
  return rows.map(({ tv_series: raw, tv_series_watch: w, title_override: o }) => {
    const s = applySeriesOverride(raw, o);
    return {
    seriesId: s.id,
    rating: w.rating,
    seenAt: w.markedAt,
    startYear: s.startYear,
    genres: s.genreBuckets,
    cast: s.castQids,
    ...seriesTime(toSeriesView(s), w.seasonsSeen),
    };
  });
}

/** Reads the profile's films and series and the names of their people, then computes the stats. */
export async function loadStats(db: Db, profileId: string, now = new Date()): Promise<Stats> {
  const res = await db.execute<Row>(sql`
    with latest as (
      select distinct on (film_id) film_id, kind, rating from reaction
      where profile_id = ${profileId}
      order by film_id, created_at desc, id desc
    ), first_seen as (
      select film_id, min(created_at) as seen_at from reaction
      where profile_id = ${profileId} and kind in ('seen', 'love', 'dislike')
      group by film_id
    )
    select l.film_id, l.kind, l.rating, s.seen_at, f.runtime_min, f.year, f.genre_buckets, f.director_qids, f.cast_qids
    from latest l join ${filmEffective} f on f.id = l.film_id left join first_seen s on s.film_id = l.film_id`);
  const rows: StatsRow[] = res.rows.map((r) => ({
    filmId: r.film_id,
    kind: r.kind,
    rating: r.rating,
    seenAt: r.seen_at == null ? null : new Date(r.seen_at),
    runtimeMin: r.runtime_min,
    year: r.year,
    genres: r.genre_buckets,
    directors: r.director_qids,
    cast: r.cast_qids,
  }));
  const series = await loadSeriesRows(db, profileId);
  const ids = [...new Set([...rows.filter((r) => SEEN_KINDS.includes(r.kind)).flatMap((r) => [...r.directors, ...r.cast]), ...series.flatMap((s) => s.cast)])];
  const names = ids.length ? await db.execute<{ id: string; name: string }>(sql`select id, name from person where id = any(${textArray(ids)})`) : { rows: [] };
  return computeStats(rows, new Map(names.rows.map((n) => [n.id, n.name])), now, series);
}
