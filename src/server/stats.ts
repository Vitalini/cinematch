import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import type { ReactionKind } from '../db/schema.ts';
import { titleOverride, tvSeries, tvSeriesWatch } from '../db/schema.ts';
import { textArray } from './candidates.ts';
import { applySeriesOverride, filmEffective, seriesOverrideJoin } from './overrides.ts';
import { ratingLevel, seriesLevel, type RatingLevel } from './rating.ts';
import { seriesTime, toSeriesView } from './series.ts';

/** Seen titles a profile needs before the favourites show, and rated titles before the most-loved genres do. */
export const MIN_FOR_FAVOURITES = 5;
/** Rated titles a genre needs to rank as most loved, so one loved film does not top the list. */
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

/** Seen titles with this genre or person. */
export interface Favourite {
  films: number;
}
export type GenreFavourite = Favourite & { genre: string };
export type PersonFavourite = Favourite & { id: string; name: string };

/** Rated titles per rating level. */
export interface Levels {
  loved: number;
  ok: number;
  notForMe: number;
}

/** A genre among the most loved: loved and rated titles with it. */
export interface MostLoved {
  genre: string;
  loved: number;
  rated: number;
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
  /** Rated films by level (old 1-10 ratings in their bands) and rated series by level. */
  levels: { films: Levels; series: Levels };
  /** Rated titles: films and series with a level. */
  rated: number;
  /** Up to five genres with at least `MIN_RATED` rated titles and one loved, by loved share. */
  mostLoved: MostLoved[];
  /** The top five by seen titles. */
  genres: GenreFavourite[];
  directors: PersonFavourite[];
  actors: PersonFavourite[];
  decades: Array<{ decade: number; films: number }>;
  unknownYear: number;
  timeline: Array<{ month: string; films: number }>;
  timelineEarlier: number;
  lowData: boolean;
  minimums: { favourites: number; rated: number; personFilms: number };
}

const byLabel = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Seen titles per key (genre or person). */
function tally<K>(rows: readonly StatsRow[], keysOf: (r: StatsRow) => readonly K[]): Map<K, number> {
  const out = new Map<K, number>();
  for (const r of rows) for (const k of new Set(keysOf(r))) out.set(k, (out.get(k) ?? 0) + 1);
  return out;
}

/** The top five by seen titles, at least `minFilms` each. */
function topByCount<T extends Favourite>(entries: Array<{ item: T; label: string }>, minFilms: number): T[] {
  return entries
    .filter((e) => e.item.films >= minFilms)
    .sort((a, b) => b.item.films - a.item.films || byLabel(a.label, b.label))
    .slice(0, TOP)
    .map((e) => e.item);
}

function people(rows: readonly StatsRow[], keysOf: (r: StatsRow) => readonly string[], names: ReadonlyMap<string, string>): PersonFavourite[] {
  const entries = [...tally(rows, keysOf)].flatMap(([id, films]) => {
    const name = names.get(id);
    return name ? [{ item: { id, name, films }, label: name }] : [];
  });
  return topByCount(entries, MIN_PERSON_FILMS);
}

const LEVEL_KEY: Record<RatingLevel, keyof Levels> = { loved: 'loved', ok: 'ok', not_for_me: 'notForMe' };

type RatedTitle = { genres: readonly string[]; level: RatingLevel | null };

function levelCounts(titles: readonly RatedTitle[]): Levels {
  const out: Levels = { loved: 0, ok: 0, notForMe: 0 };
  for (const { level } of titles) if (level) out[LEVEL_KEY[level]]++;
  return out;
}

/** Genres by loved share among rated titles (ties: more loved, then the genre id), at least `MIN_RATED` rated and one loved. */
function mostLoved(titles: readonly RatedTitle[]): MostLoved[] {
  const per = new Map<string, MostLoved>();
  for (const { genres, level } of titles) {
    if (!level) continue;
    for (const genre of new Set(genres)) {
      const g = per.get(genre) ?? { genre, loved: 0, rated: 0 };
      g.rated++;
      if (level === 'loved') g.loved++;
      per.set(genre, g);
    }
  }
  return [...per.values()]
    .filter((g) => g.rated >= MIN_RATED && g.loved > 0)
    .sort((a, b) => b.loved * a.rated - a.loved * b.rated || b.loved - a.loved || byLabel(a.genre, b.genre))
    .slice(0, TOP);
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
  const filmTitles = films.map((r) => ({ genres: r.genres, level: ratingLevel(r.kind, r.rating) }));
  const seriesTitles = series.map((s) => ({ genres: s.genres, level: seriesLevel(s.rating) }));
  const titles = [...filmTitles, ...seriesTitles];

  const genreEntries = [...tally(seen, (r) => r.genres)].map(([genre, films]) => ({ item: { genre, films }, label: genre }));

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
    levels: { films: levelCounts(filmTitles), series: levelCounts(seriesTitles) },
    rated: titles.filter((x) => x.level).length,
    mostLoved: mostLoved(titles),
    genres: topByCount(genreEntries, 1),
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
