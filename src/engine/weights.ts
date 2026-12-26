import { targetAxes } from './moods.ts';
import type { Components, RecommendRequest } from './types.ts';

export const ENGINE_VERSION = 'engine-5';

export interface Weights {
  /** Base component weights; they sum to 1. */
  taste: number;
  mood: number;
  quality: number;
  /** Rewards well-known films (`pop_pct`). */
  popularity: number;
  /** Rewards lesser-known films (`1 - pop_pct`). A "lesser-known" request swaps it with `popularity`. */
  novelty: number;
  /**
   * Base weight of the request's content (topic text or seed similarity) when the request has
   * one. It replaces `mood` for such requests; taste then gets only `contentTaste`.
   */
  content: number;
  /** Taste weight, before the cold-start share, for a request with content: it breaks ties among films that fit. */
  contentTaste: number;
  /**
   * Taste weight, before the cold-start share, for a bare mood (a mood button, or text that maps
   * onto a mood or the axes): it orders the films that fit the mood well instead of leading.
   * `taste` stays for a request with no mood, text or seed, where the profile is all there is.
   */
  moodTaste: number;
  /** Subtracted from the score of a film marked "not this". */
  notThisPenalty: number;
  /** Ratings at which the taste vector reaches half its weight. */
  tasteHalfRatings: number;
  /** MMR trade-off between score and diversity. */
  mmrLambda: number;
  /** Films taken by score into the MMR step. */
  mmrPool: number;
  /** Rows per retrieval half. */
  candidatesPerHalf: number;
  /** Diversity caps per series or franchise, per primary genre and per release band (`requestCaps` turns the band cap off). */
  maxPerSeries: number;
  maxPerGenre: number;
  maxPerEra: number;
  /** Weight of the era prior on a bare mood, for a viewer with a year of birth. It adds to the score, never to the fit. */
  ageEra: number;
  /** Weight of a child's lean toward simpler, livelier films on a bare mood (under 13). */
  kidsMood: number;
  /**
   * Subtracted from the score of a film with no family-leaning genre on a bare mood, for a viewer
   * under 13. It reorders the well-fitting films and removes none; it does not shrink with ratings.
   */
  kidsFamily: number;
  /** Films that shape the taste at which the era and kids-mood priors fall to half. */
  ageHalfRatings: number;
  /** Added to the score of a film with a genre the viewer said they love, on a request that names no topic. Never to the fit. */
  aboutGenre: number;
  /** Added to the score of a film from an era the viewer said they like, on a request that names no topic. It replaces the age era term. */
  aboutEra: number;
  /** Weight of the lean toward films for a partner or friends the viewer usually watches with, on a request that names no topic (`statedPrior`). It does not fade. */
  aboutCompany: number;
  /**
   * Half of it is added to the score of a family film (`familyFilm`) for a viewer who watches with
   * kids among other company, on a request that names no company and no topic (Kids alone presets
   * the kids filter instead). The best-fitting family films join the mood's well-fitting set for it
   * to choose from. A soft lean, never the kids filter, and it does not fade: a parent stays a parent.
   */
  aboutKids: number;
  /** Films that shape the taste at which the loved-genre and liked-era terms fall to half. */
  aboutHalfRatings: number;
}

export const DEFAULT_WEIGHTS: Weights = Object.freeze({
  taste: 0.35,
  mood: 0.35,
  quality: 0.15,
  popularity: 0.1,
  novelty: 0.05,
  content: 0.6,
  contentTaste: 0.05,
  moodTaste: 0.1,
  notThisPenalty: 0.2,
  tasteHalfRatings: 2,
  mmrLambda: 0.7,
  mmrPool: 50,
  candidatesPerHalf: 200,
  maxPerSeries: 2,
  maxPerGenre: 2,
  maxPerEra: 2,
  ageEra: 0.1,
  kidsMood: 0.05,
  kidsFamily: 0.25,
  ageHalfRatings: 10,
  aboutGenre: 0.1,
  aboutEra: 0.1,
  aboutCompany: 0.04,
  aboutKids: 0.08,
  aboutHalfRatings: 10,
});

/**
 * Share of the taste vector: `n / (n + tasteHalfRatings)`. It is 0 with no profile, 0.6 at
 * three ratings and approaches 1, so taste shifts the picks from the first few likes on.
 */
export function tasteAlpha(weights: Weights, ratedCount: number, hasTaste: boolean): number {
  const n = Math.max(0, ratedCount);
  return hasTaste && n > 0 ? n / (n + weights.tasteHalfRatings) : 0;
}

/**
 * What leads the ranking. `content`: the request names a topic or a seed, and that content is
 * the main term while taste only breaks ties. `mood`: a bare mood (a mood button, or text that
 * only describes a feel), where the mood leads and taste orders the films that fit it.
 */
export type Focus = 'content' | 'mood';

/**
 * `content` when the request names what it is about: a seed film, genre or topic words, or
 * free text that maps onto no mood and no axis. Otherwise `mood`.
 */
export function requestFocus(request: RecommendRequest): Focus {
  if (request.seed) return 'content';
  if (!request.queryVector) return 'mood';
  return request.genres?.length || (!request.moodId && !(request.axisTarget && targetAxes(request.axisTarget).length)) ? 'content' : 'mood';
}

/**
 * The component weights for one request. Taste is scaled by the cold-start share; mood is
 * dropped when the request has no mood, text or seed; a "lesser-known" request swaps the
 * popularity and novelty weights. A request with content uses `content` for the mood component
 * and `contentTaste` for taste; a bare mood uses `moodTaste`. The remaining weights are scaled
 * up proportionally so that all five sum to 1.
 */
export function effectiveWeights(weights: Weights, alpha: number, hasMood: boolean, lesserKnown = false, focus: Focus = 'mood'): Components {
  const content = focus === 'content' && hasMood;
  const taste = (content ? weights.contentTaste : hasMood ? weights.moodTaste : weights.taste) * alpha;
  const rest = {
    mood: hasMood ? (content ? weights.content : weights.mood) : 0,
    quality: weights.quality,
    popularity: lesserKnown ? weights.novelty : weights.popularity,
    novelty: lesserKnown ? weights.popularity : weights.novelty,
  };
  const total = rest.mood + rest.quality + rest.popularity + rest.novelty;
  // A weight set with nothing but taste gives the rest nothing to scale; taste then takes it all.
  if (total === 0) return { taste: 1, mood: 0, quality: 0, popularity: 0, novelty: 0 };
  const scale = (1 - taste) / total;
  return { taste, mood: rest.mood * scale, quality: rest.quality * scale, popularity: rest.popularity * scale, novelty: rest.novelty * scale };
}
