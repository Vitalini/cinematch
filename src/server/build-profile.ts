import type { ReactionKind } from '../db/schema.ts';
import type { RecommendProfile } from '../engine/types.ts';
import { normalize } from '../engine/vector.ts';
import { filmMarks } from './film-marks.ts';

export interface Reaction {
  filmId: string;
  kind: ReactionKind;
  rating?: number | null;
}

/** A "seen" film with at least this rating (1-10) counts as liked. */
export const LIKED_RATING = 8;

/** Taste weight of a reaction; 0 means it does not shape the taste vector. */
export function tasteWeight(r: Reaction): number {
  switch (r.kind) {
    case 'love':
      return 1;
    case 'seen':
      return (r.rating ?? 0) >= LIKED_RATING ? 0.8 : 0;
    case 'watchlist':
      return 0.3;
    case 'dislike':
      return -0.5;
    default:
      return 0;
  }
}

const EXCLUDING: ReadonlySet<ReactionKind> = new Set(['seen', 'watched', 'hide', 'dislike']);

/**
 * Builds the engine profile from reactions in time order; the latest reaction per film wins,
 * and a rating counts also under a list mark (`filmMarks`).
 * Taste is the normalised weighted sum of the film vectors (null when no weight is left).
 * `ratedCount` counts films with a non-zero taste weight.
 */
export function buildProfile(reactions: readonly Reaction[], vectors: ReadonlyMap<string, Float32Array>): RecommendProfile {
  const excludeIds = new Set<string>();
  const notThisIds = new Set<string>();
  const likedIds = new Set<string>();
  let sum: Float32Array | null = null;
  let ratedCount = 0;
  for (const r of [...filmMarks(reactions).values()].map((m) => m.mark).sort((a, b) => (a.filmId < b.filmId ? -1 : 1))) {
    if (EXCLUDING.has(r.kind)) excludeIds.add(r.filmId);
    if (r.kind === 'not_this') notThisIds.add(r.filmId);
    const w = tasteWeight(r);
    if (w >= 0.8) likedIds.add(r.filmId); // love, or seen and rated 8+
    const v = vectors.get(r.filmId);
    if (w === 0 || !v) continue;
    sum ??= new Float32Array(v.length);
    for (let i = 0; i < v.length; i++) sum[i]! += w * v[i]!;
    ratedCount++;
  }
  const taste = sum ? normalize(sum) : null;
  const hasTaste = taste != null && taste.some((x) => x !== 0);
  return { taste: hasTaste ? taste : null, ratedCount, excludeIds, notThisIds, likedIds };
}
