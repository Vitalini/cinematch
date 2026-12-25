import { sql, type SQL } from 'drizzle-orm';
import type { ReactionKind } from '../db/schema.ts';
import { textArray } from './candidates.ts';
import { SEEN_KINDS } from './rating.ts';

/**
 * A film has two marks: the list mark and the one that says the viewer has seen it, rated or not. The log
 * keeps both. The latest row decides, and under a latest `watchlist` row the latest row of another
 * kind still counts when it is one of these. A mark made after the list mark ends the list mark.
 */
export const KEPT_UNDER_LIST: readonly ReactionKind[] = SEEN_KINDS;

export interface FilmMarks<T> {
  /** The row that gives the taste weight and the exclusion: the kept one, else the latest. */
  mark: T;
  onList: boolean;
}

/** Both marks of each film, from its rows in time order. `filmMarkRows` is the same rule in SQL. */
export function filmMarks<T extends { filmId: string; kind: ReactionKind }>(rows: readonly T[]): Map<string, FilmMarks<T>> {
  const latest = new Map<string, T>();
  const under = new Map<string, T>();
  for (const r of rows) {
    latest.set(r.filmId, r);
    if (r.kind !== 'watchlist') under.set(r.filmId, r);
  }
  return new Map(
    [...latest].map(([id, last]) => {
      const onList = last.kind === 'watchlist';
      const kept = under.get(id);
      return [id, { mark: onList && kept && KEPT_UNDER_LIST.includes(kept.kind) ? kept : last, onList }];
    }),
  );
}

/**
 * The rows of `reaction` that count now, as a subquery: the latest row of each film of each profile,
 * and under a latest `watchlist` row the mark it keeps. So a film that is rated and on the list has
 * two rows; count films with `distinct`. `where` limits the rows by profile or by film.
 */
export const filmMarkRows = (where: SQL = sql`true`): SQL => sql`(
  select id, profile_id, film_id, kind, rating, request_id, created_at from (
    select r.*,
      row_number() over (partition by profile_id, film_id order by created_at desc, id desc) as place,
      row_number() over (partition by profile_id, film_id, kind = 'watchlist' order by created_at desc, id desc) as place_in_kind,
      first_value(kind) over (partition by profile_id, film_id order by created_at desc, id desc) as latest_kind
    from reaction r where ${where}
  ) placed
  where place = 1 or (latest_kind = 'watchlist' and place_in_kind = 1 and kind = any(${textArray(KEPT_UNDER_LIST)}))
)`;
