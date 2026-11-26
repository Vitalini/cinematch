import type { AxisPoint } from '../../engine/moods.ts';
import type { GenreBucket } from '../wikidata/genres.ts';

const p = (tone: number, pace: number, intensity: number, complexity: number): AxisPoint => ({ tone, pace, intensity, complexity });

/** Offset in [-1, 1] per axis for each genre bucket. A film's prior is the mean over its buckets. */
export const GENRE_PRIORS: Record<GenreBucket, AxisPoint> = {
  action: p(0.1, 0.8, 0.3, -0.3),
  adventure: p(-0.3, 0.6, 0.1, -0.1),
  animation: p(-0.6, 0.2, -0.5, -0.4),
  biography: p(0.2, -0.4, 0.3, 0.2),
  comedy: p(-0.8, 0.3, -0.6, -0.4),
  crime: p(0.6, 0.2, 0.5, 0.3),
  documentary: p(0.1, -0.5, 0.1, 0.2),
  drama: p(0.3, -0.4, 0.5, 0.2),
  family: p(-0.9, 0.1, -0.8, -0.6),
  fantasy: p(-0.2, 0.3, 0.1, 0.1),
  history: p(0.3, -0.3, 0.4, 0.3),
  horror: p(1.0, 0.2, 0.8, -0.1),
  music: p(-0.5, 0.1, -0.2, -0.3),
  mystery: p(0.4, 0.0, 0.3, 0.6),
  romance: p(-0.4, -0.3, 0.1, -0.2),
  science_fiction: p(0.2, 0.3, 0.2, 0.6),
  sport: p(-0.3, 0.4, 0.1, -0.4),
  thriller: p(0.6, 0.5, 0.6, 0.3),
  war: p(0.8, 0.2, 0.9, 0.2),
  western: p(0.3, 0.0, 0.3, -0.1),
};

/** The mean prior over a film's buckets; zero on every axis when it has none we know. */
export function genrePrior(buckets: readonly string[]): AxisPoint {
  const known = buckets.filter((b): b is GenreBucket => b in GENRE_PRIORS);
  const out = p(0, 0, 0, 0);
  for (const b of known) for (const a of Object.keys(out) as Array<keyof AxisPoint>) out[a] += GENRE_PRIORS[b][a] / known.length;
  return out;
}
