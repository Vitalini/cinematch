import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { textArray } from './candidates.ts';

/** What a card shows about a film. Display data only: none of it feeds the ranking. */
export interface FilmView {
  id: string;
  title: string;
  year: number | null;
  runtimeMin: number | null;
  /** Genre buckets, the primary genre first. */
  genres: string[];
  primaryGenre: string | null;
  /** The first sentences of the English Wikipedia lead, else the catalog description. */
  excerpt: string | null;
  wikipediaUrl: string | null;
}

type FilmViewRow = {
  id: string;
  title: string;
  year: number | null;
  runtime_min: number | null;
  genre_buckets: string[];
  primary_genre: string | null;
  description: string | null;
  enwiki_title: string | null;
  lead_excerpt: string | null;
};

export const wikipediaUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

function toView(r: FilmViewRow): FilmView {
  const genres = r.primary_genre ? [r.primary_genre, ...r.genre_buckets.filter((g) => g !== r.primary_genre)] : r.genre_buckets;
  return {
    id: r.id,
    title: r.title,
    year: r.year,
    runtimeMin: r.runtime_min,
    genres,
    primaryGenre: r.primary_genre,
    excerpt: r.lead_excerpt ?? r.description,
    wikipediaUrl: r.enwiki_title ? wikipediaUrl(r.enwiki_title) : null,
  };
}

/** Film views by id, in the order of `ids`; unknown ids are skipped. */
export async function filmViews(db: Db, ids: readonly string[]): Promise<FilmView[]> {
  if (ids.length === 0) return [];
  const res = await db.execute<FilmViewRow>(sql`
    select f.id, f.title, f.year, f.runtime_min, f.genre_buckets, f.primary_genre, f.description, f.enwiki_title, t.lead_excerpt
    from film f left join film_text t on t.film_id = f.id
    where f.id = any(${textArray(ids)})`);
  const byId = new Map(res.rows.map((r) => [r.id, toView(r)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Films whose title matches `q`: exact, then prefix, then trigram similarity; better-known films first on ties. */
export async function searchFilms(db: Db, q: string, limit = 8): Promise<FilmView[]> {
  const escaped = q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`);
  const prefix = `${escaped}%`;
  const res = await db.execute<{ id: string }>(sql`
    select f.id from film f join film_embedding e on e.film_id = f.id
    where lower(f.title) like ${`%${prefix}`} or similarity(lower(f.title), lower(${q})) >= 0.3
    order by lower(f.title) = lower(${q}) desc, lower(f.title) like ${prefix} desc, similarity(lower(f.title), lower(${q})) desc,
      f.sitelinks desc, substring(f.id from 2)::bigint
    limit ${limit}`);
  return filmViews(db, res.rows.map((r) => r.id));
}

/**
 * Films to mark on the first visit: the best-known film whose strongest mood is each of the
 * twelve moods, then the best-known films overall up to `n`. Documentaries are left out.
 */
export async function onboardingFilms(db: Db, n = 15): Promise<FilmView[]> {
  const perMood = await db.execute<{ id: string }>(sql`
    select id from (
      select f.id, f.pop_pct, f.sitelinks,
        row_number() over (partition by m.moods->0->>'id' order by f.pop_pct desc nulls last, f.sitelinks desc, substring(f.id from 2)::bigint) as rn
      from film f join film_mood m on m.film_id = f.id join film_embedding e on e.film_id = f.id
      where jsonb_array_length(m.moods) > 0 and not ('documentary' = any(f.genre_buckets))
    ) ranked
    where rn = 1
    order by pop_pct desc nulls last, sitelinks desc, substring(id from 2)::bigint`);
  const ids = perMood.rows.map((r) => r.id).slice(0, n);
  const rest = await db.execute<{ id: string }>(sql`
    select f.id from film f join film_embedding e on e.film_id = f.id
    where not ('documentary' = any(f.genre_buckets)) and f.id <> all(${textArray(ids)})
    order by f.pop_pct desc nulls last, f.sitelinks desc, substring(f.id from 2)::bigint
    limit ${Math.max(0, n - ids.length)}`);
  return filmViews(db, [...ids, ...rest.rows.map((r) => r.id)]);
}

/** True when any TMDB display data is stored, so the TMDB notice must show. */
export async function tmdbShown(db: Db): Promise<boolean> {
  const res = await db.execute<{ shown: boolean }>(sql`select exists (select 1 from tmdb_display) as shown`);
  return res.rows[0]?.shown === true;
}
