import type { ReactionKind } from '../db/schema.ts';

/**
 * The three ratings a viewer gives a film or a series: Loved it, It was OK, Not for me.
 * No runtime import, so client components can use this module.
 */
export const RATING_LEVELS = ['loved', 'ok', 'not_for_me'] as const;
export type RatingLevel = (typeof RATING_LEVELS)[number];

/** The reaction kinds that rate a film; each one also marks it seen. Clearing a rating deletes these rows. */
export const RATED_KINDS = ['love', 'seen', 'dislike'] as const satisfies readonly ReactionKind[];
export type RatedKind = (typeof RATED_KINDS)[number];

/** The reaction kinds that mark a film as seen: the ratings, and `watched`, which holds no opinion. A stored `seen` means It was OK. */
export const SEEN_KINDS = [...RATED_KINDS, 'watched'] as const satisfies readonly ReactionKind[];
export type SeenKind = (typeof SEEN_KINDS)[number];

/** What the row that marks a film as seen stores: the kind, and a 1-10 rating in old rows. */
export interface StoredRating {
  kind: SeenKind;
  rating: number | null;
}

const KIND_OF: Record<RatingLevel, RatedKind> = { loved: 'love', ok: 'seen', not_for_me: 'dislike' };

/** The kind a level is stored as, with a null rating. */
export const levelKind = (level: RatingLevel): RatedKind => KIND_OF[level];

/** The lowest 1-10 rating that reads as Loved it. */
export const LOVED_MIN_RATING = 8;

/** A 1-10 rating read in bands: 8-10 Loved it, 5-7 It was OK, 1-4 Not for me. */
const band = (rating: number): RatingLevel => (rating >= LOVED_MIN_RATING ? 'loved' : rating >= 5 ? 'ok' : 'not_for_me');

/**
 * The level of a stored film reaction, or null when the kind rates nothing. A `seen` row with a
 * 1-10 rating (only in old rows) shows as its band; the taste weight of that row does not change.
 */
export function ratingLevel(kind: ReactionKind, rating: number | null): RatingLevel | null {
  switch (kind) {
    case 'love':
      return 'loved';
    case 'dislike':
      return 'not_for_me';
    case 'seen':
      return rating == null ? 'ok' : band(rating);
    default:
      return null;
  }
}

/** The 1-10 rating a series level is stored as in `tv_series_watch.rating`. */
export const SERIES_LEVEL_RATING: Record<RatingLevel, number> = { loved: 9, ok: 6, not_for_me: 3 };

/** The level of a stored series rating; null means seen and not rated. */
export const seriesLevel = (rating: number | null): RatingLevel | null => (rating == null ? null : band(rating));
