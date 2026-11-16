import type { Components } from './types.ts';

export const ENGINE_VERSION = 'engine-1';

export interface Weights {
  /** Base component weights; they sum to 1. */
  taste: number;
  mood: number;
  quality: number;
  novelty: number;
  /** Subtracted from the score of a film marked "not this". */
  notThisPenalty: number;
  /** Ratings needed for the taste vector to reach its full weight. */
  coldStartRatings: number;
  /** MMR trade-off between score and diversity. */
  mmrLambda: number;
  /** Films taken by score into the MMR step. */
  mmrPool: number;
  /** Rows per retrieval half. */
  candidatesPerHalf: number;
  /** Diversity caps per series or franchise and per primary genre. */
  maxPerSeries: number;
  maxPerGenre: number;
}

export const DEFAULT_WEIGHTS: Weights = Object.freeze({
  taste: 0.4,
  mood: 0.35,
  quality: 0.15,
  novelty: 0.1,
  notThisPenalty: 0.2,
  coldStartRatings: 30,
  mmrLambda: 0.7,
  mmrPool: 50,
  candidatesPerHalf: 200,
  maxPerSeries: 2,
  maxPerGenre: 2,
});

/** Share of the taste vector, from 0 with no profile to 1 at `coldStartRatings` ratings. */
export function tasteAlpha(weights: Weights, ratedCount: number, hasTaste: boolean): number {
  return hasTaste ? Math.min(1, Math.max(0, ratedCount) / weights.coldStartRatings) : 0;
}

/**
 * The component weights for one request. Taste is scaled by the cold-start share; mood is
 * dropped when the request has no mood, text or seed. The remaining weights are scaled up
 * proportionally so that all four sum to 1.
 */
export function effectiveWeights(weights: Weights, alpha: number, hasMood: boolean): Components {
  const taste = weights.taste * alpha;
  const rest = { mood: hasMood ? weights.mood : 0, quality: weights.quality, novelty: weights.novelty };
  const scale = (1 - taste) / (rest.mood + rest.quality + rest.novelty);
  return { taste, mood: rest.mood * scale, quality: rest.quality * scale, novelty: rest.novelty * scale };
}
