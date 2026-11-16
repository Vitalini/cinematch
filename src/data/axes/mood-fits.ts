import { MOODS } from '../../engine/moods.ts';
import type { MoodId } from '../../engine/types.ts';
import { dot } from '../../engine/vector.ts';
import { percentiles } from './zero-shot.ts';

export type MoodFits = Partial<Record<MoodId, number>>;

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * A continuous fit of every film to every mood, so a film just outside its stored top 3 still
 * ranks: the catalog percentile of `cos(e_film, mood centroid)`, rounded to 0.01. It measures
 * what a film is about; the engine adds the axis match itself. A mood without a centroid gets
 * no entry. Reuses the stored vectors and centroids only.
 */
export function continuousFits(films: ReadonlyArray<{ vector: ArrayLike<number> }>, centroids: Partial<Record<MoodId, ArrayLike<number>>>): MoodFits[] {
  const out = films.map(() => ({}) as MoodFits);
  for (const m of MOODS) {
    const centroid = centroids[m.id];
    if (!centroid) continue;
    percentiles(films.map((f) => dot(f.vector, centroid))).forEach((p, i) => (out[i]![m.id] = round2(p)));
  }
  return out;
}
