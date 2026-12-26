import { sql, type SQL } from 'drizzle-orm';
import { tmdbImagePath } from '../data/tmdb/client.ts';
import { oldestWatch } from '../data/tmdb/watch.ts';
import type { Db } from '../db/client.ts';
import { ERA_IDS, ERA_YEARS } from '../engine/about.ts';
import { NO_RULE, type Suitability } from '../engine/age.ts';
import { isFresh } from '../engine/fresh.ts';
import { normalisePoint, type Axis, type AxisPoint } from '../engine/moods.ts';
import type { Axes } from '../engine/types.ts';
import type { AboutYou } from './about-answers.ts';
import { meanCriticScore, suitabilitySql, textArray, withoutNeverSql } from './candidates.ts';
import { filmImagesOn, tmdbDisplayOn } from './film-images/layer.ts';
import { freshRows } from './film-images/rows.ts';
import { pathTag } from './film-images/store.ts';
import { mainGenreFirst } from './genre-order.ts';
import { filmEffective, moodEffective } from './overrides.ts';
import { requestDay } from './request-day.ts';
import { wikipediaUrl } from './wikipedia-url.ts';

/** What a card shows about a film. Display data only: none of it feeds the ranking. */
export interface FilmView {
  id: string;
  title: string;
  year: number | null;
  /** Released in the 24 months before the request day. */
  fresh?: true;
  runtimeMin: number | null;
  /** Genre buckets, the primary genre first. */
  genres: string[];
  primaryGenre: string | null;
  /** The first sentences of the English Wikipedia lead, else the catalog description. */
  excerpt: string | null;
  wikipediaUrl: string | null;
  /** The film's place on the 1-5 mood axes. Absent when the film is not tagged. */
  look?: AxisPoint;
  /** At most two names, in stored order. */
  directors: string[];
  /** The mean of the stored critic scores, 0-1. */
  criticScore: number | null;
  awardWins: number;
  /** The rating from TMDB. Present only when the optional enrichment stored a row and TMDB data may show. */
  tmdb?: { voteAverage: number | null; voteCount: number | null };
  /** The images the film has, each with the tag for its address (`filmImageAddress`). Present only while film images are on. */
  images?: { poster?: string; backdrop?: string };
  /** The server can say where to watch the film, by region (`GET /api/v1/films/{id}/watch`). Present only while that may show. */
  watch?: true;
}

type FilmViewRow = {
  id: string;
  title: string;
  year: number | null;
  release_date: string | null;
  runtime_min: number | null;
  genre_buckets: string[];
  primary_genre: string | null;
  description: string | null;
  enwiki_title: string | null;
  lead_excerpt: string | null;
  tmdb_id: number | null;
  poster_path: string | null;
  backdrop_path: string | null;
  vote_average: number | null;
  vote_count: number | null;
  tone: number | null;
  pace: number | null;
  intensity: number | null;
  complexity: number | null;
  critic_scores: Array<{ value: number }> | null;
  award_wins: number;
  watch: boolean;
  directors: string[];
};

/** The part of the TMDB data that may show. */
interface Shown {
  rating: boolean;
  images: boolean;
  watch: boolean;
}

function imageTags(r: FilmViewRow): FilmView['images'] {
  const poster = tmdbImagePath(r.poster_path);
  const backdrop = tmdbImagePath(r.backdrop_path);
  if (!poster && !backdrop) return undefined;
  return { ...(poster && { poster: pathTag(poster) }), ...(backdrop && { backdrop: pathTag(backdrop) }) };
}

function toView(r: FilmViewRow, today: string, shown: Shown): FilmView {
  const genres = mainGenreFirst(r.primary_genre, r.genre_buckets);
  const view: FilmView = {
    id: r.id,
    title: r.title,
    year: r.year,
    runtimeMin: r.runtime_min,
    genres,
    primaryGenre: r.primary_genre,
    excerpt: r.lead_excerpt ?? r.description,
    wikipediaUrl: r.enwiki_title ? wikipediaUrl(r.enwiki_title) : null,
    directors: r.directors,
    criticScore: meanCriticScore(r.critic_scores),
    awardWins: r.award_wins,
  };
  if (isFresh(r.release_date, today)) view.fresh = true;
  const { tone, pace, intensity, complexity } = r;
  if (tone != null && pace != null && intensity != null && complexity != null) view.look = { tone, pace, intensity, complexity };
  if (shown.rating && r.tmdb_id != null) view.tmdb = { voteAverage: r.vote_average, voteCount: r.vote_count };
  const images = shown.images && imageTags(r);
  if (images) view.images = images;
  if (shown.watch && r.watch) view.watch = true;
  return view;
}

/** The films without the mark `watch` on those that the age rule refuses (`only`: the films it admits): their section would stay empty. */
export const watchOnlyOf = (views: readonly FilmView[], only: ReadonlySet<string> | undefined): FilmView[] => views.map((v) => (only?.has(v.id) === false ? { ...v, watch: undefined } : v));

/** The most director names a card names. */
const MAX_DIRECTORS = 2;

/** Film views by id, in the order of `ids`; unknown ids are skipped. */
export async function filmViews(db: Db, ids: readonly string[], today = requestDay()): Promise<FilmView[]> {
  if (ids.length === 0) return [];
  const now = Date.now();
  const res = await db.execute<FilmViewRow>(sql`
    select f.id, f.title, f.year, f.release_date::text as release_date, f.runtime_min, f.genre_buckets, f.primary_genre, f.description, f.enwiki_title, t.lead_excerpt,
      d.tmdb_id, d.poster_path, d.backdrop_path, d.vote_average, d.vote_count, m.tone, m.pace, m.intensity, m.complexity, f.critic_scores, f.award_wins,
      exists (select 1 from tmdb_watch w where w.film_id = f.id and w.tmdb_id = f.tmdb_id and w.fetched_at >= ${oldestWatch(now)}) as watch,
      array(select p.name from unnest(f.director_qids) with ordinality as q(person_id, n) join person p on p.id = q.person_id order by q.n limit ${MAX_DIRECTORS}) as directors
    from ${filmEffective} f left join film_text t on t.film_id = f.id left join ${moodEffective} m on m.film_id = f.id
      left join (select * from tmdb_display where ${freshRows(now)}) d on d.film_id = f.id
    where f.id = any(${textArray(ids)})`);
  const shown = { rating: tmdbDisplayOn(), images: filmImagesOn(), watch: tmdbDisplayOn() };
  const byId = new Map(res.rows.map((r) => [r.id, toView(r, today, shown)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** From this many loved films on, their average says something about the viewer. */
const LOVED_AVERAGE_MIN = 5;

/** The average place of the loved films on the four axes, 0-1, or null with fewer than five loved films. A film without tags counts as loved but has no place. */
export async function lovedAverage(db: Db, lovedIds: readonly string[]): Promise<Axes | null> {
  if (lovedIds.length < LOVED_AVERAGE_MIN) return null;
  const res = await db.execute<Record<Axis, number | null>>(sql`
    select avg(m.tone)::float8 as tone, avg(m.pace)::float8 as pace, avg(m.intensity)::float8 as intensity, avg(m.complexity)::float8 as complexity
    from ${moodEffective} m where m.film_id = any(${textArray(lovedIds)})`);
  const { tone, pace, intensity, complexity } = res.rows[0]!;
  return tone != null && pace != null && intensity != null && complexity != null ? normalisePoint({ tone, pace, intensity, complexity }) : null;
}

/** The era id of the effective film `f` from its year, as SQL; null for an unknown year. */
const eraSql = sql`(case ${sql.join(
  ERA_IDS.map((id) => (ERA_YEARS[id].to != null ? sql`when f.year <= ${ERA_YEARS[id].to} then ${id}` : sql`when f.year is not null then ${id}`)),
  sql` `,
)} end)`;

/**
 * Films from the loved genres and liked eras, up to `n`: first the films with both (when both are
 * given), then those with either. Inside a tier the loved genres take turns in the viewer's order
 * (the eras do when no genre is loved), each by popularity. Documentaries only when loved.
 */
async function statedFilms(db: Db, about: AboutYou, where: SQL, n: number): Promise<string[]> {
  const { lovedGenres, eras } = about;
  if (lovedGenres.length + eras.length === 0) return [];
  const lovedPos = lovedGenres.length ? sql`(select min(array_position(${textArray(lovedGenres)}, g)) from unnest(f.genre_buckets) g)` : sql`null::int`;
  const eraPos = eras.length ? sql`array_position(${textArray(eras)}, ${eraSql})` : sql`null::int`;
  const tier = lovedGenres.length && eras.length ? sql`case when ${lovedPos} is not null and ${eraPos} is not null then 0 else 1 end` : sql`0`;
  const documentaries = lovedGenres.includes('documentary') ? sql`true` : sql`not ('documentary' = any(f.genre_buckets))`;
  const res = await db.execute<{ id: string }>(sql`
    select id from (
      select f.id, f.pop_pct, f.sitelinks, ${tier} as tier, ${lovedPos} as loved_pos, ${eraPos} as era_pos,
        row_number() over (
          partition by ${tier}, ${lovedPos}, case when ${lovedPos} is null then ${eraPos} end
          order by f.pop_pct desc nulls last, f.sitelinks desc, substring(f.id from 2)::bigint
        ) as rn
      from ${filmEffective} f join film_embedding e on e.film_id = f.id left join ${moodEffective} m on m.film_id = f.id
      where ${where} and ${documentaries} and (${lovedPos} is not null or ${eraPos} is not null)
    ) ranked
    order by tier, rn, loved_pos nulls last, era_pos, pop_pct desc nulls last, sitelinks desc, substring(id from 2)::bigint
    limit ${n}`);
  return res.rows.map((r) => r.id);
}

/**
 * Films to rate on the first visit: the best-known film whose strongest mood is each of the
 * twelve moods, then the best-known films overall up to `n`. Documentaries are left out.
 */
async function popularFilms(db: Db, where: SQL, n: number): Promise<string[]> {
  const perMood = await db.execute<{ id: string }>(sql`
    select id from (
      select f.id, f.pop_pct, f.sitelinks,
        row_number() over (partition by m.moods->0->>'id' order by f.pop_pct desc nulls last, f.sitelinks desc, substring(f.id from 2)::bigint) as rn
      from ${filmEffective} f join ${moodEffective} m on m.film_id = f.id join film_embedding e on e.film_id = f.id
      where jsonb_array_length(m.moods) > 0 and not ('documentary' = any(f.genre_buckets)) and ${where}
    ) ranked
    where rn = 1
    order by pop_pct desc nulls last, sitelinks desc, substring(id from 2)::bigint`);
  const ids = perMood.rows.map((r) => r.id).slice(0, n);
  const rest = await db.execute<{ id: string }>(sql`
    select f.id from ${filmEffective} f join film_embedding e on e.film_id = f.id left join ${moodEffective} m on m.film_id = f.id
    where not ('documentary' = any(f.genre_buckets)) and f.id <> all(${textArray(ids)}) and ${where}
    order by f.pop_pct desc nulls last, f.sitelinks desc, substring(f.id from 2)::bigint
    limit ${Math.max(0, n - ids.length)}`);
  return [...ids, ...rest.rows.map((r) => r.id)];
}

/** A film with the series and the franchise it belongs to. */
export type GroupedFilm = {
  id: string;
  series_qid: string | null;
  franchise_qid: string | null;
};

/**
 * Collects films in the order they are added, one per series or franchise: a film that shares
 * either with a film already taken is left out.
 */
export function onePerGroup() {
  const ids: string[] = [];
  const groups = new Set<string>();
  return {
    ids,
    add(films: readonly GroupedFilm[], max: number) {
      for (const f of films) {
        if (ids.length >= max) return;
        const own = [f.series_qid, f.franchise_qid].filter((q) => q != null);
        if (own.some((q) => groups.has(q))) continue;
        for (const q of own) groups.add(q);
        ids.push(f.id);
      }
    },
  };
}

/** Films read beyond `n` for the Taste screen, so the list still fills after one per series or franchise. */
const GROUP_SPARE = 20;

/**
 * Films to rate on the Taste screen, up to `n`. With loved genres or liked eras, their films come
 * first (`statedFilms`); the popular list fills the rest in its own order. One film per series or
 * franchise. Hidden films, films of a never genre and films that fail the viewer's age rule are
 * left out.
 */
export async function onboardingFilms(db: Db, rule: Suitability = NO_RULE, about: AboutYou | null = null, n = 30): Promise<FilmView[]> {
  const where = sql`not f.hidden and ${suitabilitySql(rule)} and ${withoutNeverSql(about?.neverGenres)}`;
  const read = n + GROUP_SPARE;
  const stated = about ? await statedFilms(db, about, where, read) : [];
  const chosen = new Set(stated);
  // Enough of the popular list that it still fills the grid once the stated films are taken out.
  const popular = (await popularFilms(db, where, read + stated.length)).filter((id) => !chosen.has(id));
  const ordered = [...stated, ...popular];
  const res = await db.execute<GroupedFilm>(sql`select f.id, f.series_qid, f.franchise_qid from ${filmEffective} f where f.id = any(${textArray(ordered)})`);
  const byId = new Map(res.rows.map((r) => [r.id, r]));
  const list = onePerGroup();
  list.add(ordered.flatMap((id) => byId.get(id) ?? []), n);
  return filmViews(db, list.ids);
}

/** True when TMDB display data is stored and may show, so the TMDB notice must show. */
export async function tmdbShown(db: Db): Promise<boolean> {
  if (!tmdbDisplayOn()) return false;
  const res = await db.execute<{ shown: boolean }>(sql`select exists (select 1 from tmdb_display where ${freshRows(Date.now())}) as shown`);
  return res.rows[0]?.shown === true;
}
