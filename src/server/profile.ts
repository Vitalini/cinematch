import { eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { filmEmbedding, reaction, type ReactionKind } from '../db/schema.ts';
import type { RecommendProfile, Viewer } from '../engine/types.ts';
import { buildProfile, LIKED_RATING, type Reaction } from './build-profile.ts';
import { RATED_KINDS, type RatedKind } from './rating.ts';
import { parseVector } from './candidates.ts';

/** Film vectors by id, from `film_embedding`. */
export async function filmVectors(db: Db, ids: readonly string[]): Promise<Map<string, Float32Array>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: filmEmbedding.filmId, v: sql<string>`${filmEmbedding.embedding}::text` })
    .from(filmEmbedding)
    .where(inArray(filmEmbedding.filmId, [...ids]));
  return new Map(rows.map((r) => [r.id, parseVector(r.v)]));
}

/**
 * The films some stored profile likes now, by id: the latest reaction of a profile to a film is a
 * love, or a seen mark rated `LIKED_RATING` or more (as `tasteWeight` reads it).
 */
export async function likedFilmIds(db: Db): Promise<string[]> {
  const res = await db.execute<{ film_id: string }>(sql`
    select distinct film_id from (
      select distinct on (profile_id, film_id) film_id, kind, rating from reaction order by profile_id, film_id, created_at desc, id desc
    ) latest
    where kind = 'love' or (kind = 'seen' and rating >= ${LIKED_RATING})
    order by film_id`);
  return res.rows.map((r) => r.film_id);
}

/** What a film's rating was at an earlier time; a null `kind` means it had none. */
export interface EarlierRating {
  filmId: string;
  kind: RatedKind | null;
  rating: number | null;
}

/**
 * The reactions with the ratings of the films in `earlier` put back. The present rating rows of such a
 * film go, so a watchlist or hide row under them counts again; the earlier rating takes the place of the
 * last one, or comes last when the rating was cleared.
 */
export function withEarlierRatings(reactions: readonly Reaction[], earlier: readonly EarlierRating[]): Reaction[] {
  const back = new Map(earlier.map((e) => [e.filmId, e]));
  const isRating = (r: Reaction) => (RATED_KINDS as readonly ReactionKind[]).includes(r.kind);
  const last = new Map(reactions.flatMap((r, i) => (back.has(r.filmId) && isRating(r) ? [[r.filmId, i] as const] : [])));
  const before = ({ filmId, kind, rating }: EarlierRating): Reaction[] => (kind ? [{ filmId, kind, rating }] : []);
  return [
    ...reactions.flatMap((r, i) => {
      const e = back.get(r.filmId);
      if (!e || !isRating(r)) return [r];
      return last.get(r.filmId) === i ? before(e) : [];
    }),
    ...earlier.filter((e) => !last.has(e.filmId)).flatMap(before),
  ];
}

/** The engine profile of a stored profile, with the ratings in `earlier` put back. Read-only: it does not write `profile_taste`. */
export async function loadProfile(db: Db, profileId: string, earlier: readonly EarlierRating[] = []): Promise<RecommendProfile> {
  const stored = await db
    .select({ filmId: reaction.filmId, kind: reaction.kind, rating: reaction.rating })
    .from(reaction)
    .where(eq(reaction.profileId, profileId))
    .orderBy(reaction.createdAt, reaction.id);
  const rows = withEarlierRatings(stored, earlier);
  return buildProfile(rows, await filmVectors(db, [...new Set(rows.map((r) => r.filmId))]));
}

/** The viewer the engine reads, with the current UTC year; undefined without a year of birth. */
export const viewerOf = (birthYear: number | null, refYear = new Date().getUTCFullYear()): Viewer | undefined =>
  birthYear == null ? undefined : { birthYear, refYear };
