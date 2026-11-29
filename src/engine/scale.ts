import type { Candidate } from './types.ts';
import { dot } from './vector.ts';

/**
 * Where the catalog's films sit against one reference vector (a query, a seed, a taste or a
 * liked film): the cosine at the median, the 90th, 99th, 99.5th and 99.9th percentile, and the
 * best. A film reference (a seed or a liked film) leaves itself out.
 * Cosines in this embedding space sit in a narrow band whose position depends on the
 * reference, so every similarity term and threshold is read against the reference's own scale
 * instead of a fixed cosine.
 */
export interface SimilarityScale {
  p50: number;
  p90: number;
  p99: number;
  p995: number;
  p999: number;
  max: number;
}

export const SCALE_QUANTILES = [0.5, 0.9, 0.99, 0.995, 0.999] as const;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** The scale of a set of cosines, interpolated as SQL `percentile_cont` does. */
export function scaleFrom(cosines: readonly number[]): SimilarityScale {
  const s = [...cosines].sort((a, b) => a - b);
  const at = (q: number) => {
    if (s.length === 0) return 0;
    const pos = q * (s.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(s.length - 1, lo + 1);
    return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
  };
  const [p50, p90, p99, p995, p999] = SCALE_QUANTILES.map(at) as [number, number, number, number, number];
  return { p50, p90, p99, p995, p999, max: at(1) };
}

/** Cosines at or above this count as the reference itself and stay out of its scale. */
export const SELF_COS = 0.999999;

/** The scale of `vector` over `films`; for a film reference (`excludeSelf`) without the film itself. */
export const catalogScale = (films: readonly Pick<Candidate, 'embedding'>[], vector: ArrayLike<number>, excludeSelf = false) =>
  scaleFrom(films.map((f) => dot(f.embedding, vector)).filter((c) => !excludeSelf || c < SELF_COS));

/**
 * A cosine read against its reference's scale: 0 at the catalog median, 1 at the best match,
 * linear in between and clamped. Every reference spreads its candidates over the same range.
 */
export function relativeSimilarity(cos: number, s: SimilarityScale): number {
  const span = s.max - s.p50;
  return span > 0 ? clamp01((cos - s.p50) / span) : cos >= s.max ? 1 : 0;
}

/** Scales of the reference vectors of one request; the engine fills any that are missing from the candidates. */
export interface Scales {
  taste?: SimilarityScale;
  query?: SimilarityScale;
  seed?: SimilarityScale;
  /** Per liked film, for the "close to a film you loved" reason. */
  liked?: ReadonlyMap<string, SimilarityScale>;
}
