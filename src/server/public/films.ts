import { sql } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { isFresh, yearOnly } from '../../engine/fresh.ts';
import type { AxisPoint } from '../../engine/moods.ts';
import { textArray } from '../candidates.ts';
import { filmEffective, moodEffective } from '../overrides.ts';
import type { CoreFilm } from '../recommend-core.ts';
import { wikipediaUrl } from '../wikipedia-url.ts';
import type { Film } from './schemas.ts';

/** A film of the public API, with the two fields that only its reason lines read. */
export type PublicFilm = Film & CoreFilm;

type Row = {
  id: string;
  title: string;
  year: number | null;
  release_date: string | null;
  runtime_min: number | null;
  genre_buckets: string[];
  primary_genre: string | null;
  enwiki_title: string | null;
  rated_age: number | null;
  tag_age: number | null;
} & (AxisPoint | Record<keyof AxisPoint, null>);

/** The higher of the age from the rating and the age from the tag. */
function minAgeOf({ rated_age, tag_age }: Row): Film['minAge'] {
  if (rated_age == null && tag_age == null) return null;
  return (rated_age ?? -1) >= (tag_age ?? -1) ? { value: rated_age!, basis: 'rating' } : { value: tag_age!, basis: 'estimate' };
}

function toFilm(r: Row, today: string): PublicFilm {
  return {
    id: r.id,
    title: r.title,
    year: r.year,
    releaseDate: r.release_date && !yearOnly(r.release_date) ? r.release_date : null,
    runtimeMin: r.runtime_min,
    genres: r.primary_genre ? [r.primary_genre, ...r.genre_buckets.filter((g) => g !== r.primary_genre)] : r.genre_buckets,
    fresh: isFresh(r.release_date, today),
    minAge: minAgeOf(r),
    wikipediaUrl: r.enwiki_title ? wikipediaUrl(r.enwiki_title) : null,
    primaryGenre: r.primary_genre,
    ...(r.tone != null && { look: { tone: r.tone, pace: r.pace, intensity: r.intensity, complexity: r.complexity } }),
  };
}

/** The visible films by id, in the order of `ids`; hidden and unknown ids are skipped. */
export async function publicFilms(db: Db, ids: readonly string[], today: string): Promise<PublicFilm[]> {
  if (ids.length === 0) return [];
  const res = await db.execute<Row>(sql`
    select f.id, f.title, f.year, f.release_date::text as release_date, f.runtime_min, f.genre_buckets, f.primary_genre, f.enwiki_title,
      f.min_age as rated_age, m.tag_min_age as tag_age, m.tone, m.pace, m.intensity, m.complexity
    from ${filmEffective} f left join ${moodEffective} m on m.film_id = f.id
    where f.id = any(${textArray(ids)}) and not f.hidden`);
  const byId = new Map(res.rows.map((r) => [r.id, toFilm(r, today)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** The fields a caller gets. */
export const filmShape = ({ id, title, year, releaseDate, runtimeMin, genres, fresh, minAge, wikipediaUrl }: PublicFilm): Film => ({
  id,
  title,
  year,
  releaseDate,
  runtimeMin,
  genres,
  fresh,
  minAge,
  wikipediaUrl,
});
