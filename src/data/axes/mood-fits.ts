import { AXES, MOODS, normaliseAxis, type AxisPoint } from '../../engine/moods.ts';
import type { MoodId } from '../../engine/types.ts';
import { dot } from '../../engine/vector.ts';
import { percentiles } from './zero-shot.ts';

export type MoodFits = Partial<Record<MoodId, number>>;

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * A continuous fit of every film to every mood, so a film just outside its stored top 3 still
 * ranks: `0.5 * pct(cos(e_film, centroid)) + 0.5 * (1 - axis distance / 4)`, rounded to 0.01.
 * A mood without a centroid uses the axis term alone. Reuses stored vectors and axes only.
 */
export function continuousFits(films: ReadonlyArray<{ vector: ArrayLike<number>; axes: AxisPoint }>, centroids: Partial<Record<MoodId, ArrayLike<number>>>): MoodFits[] {
  const out = films.map(() => ({}) as MoodFits);
  for (const m of MOODS) {
    const centroid = centroids[m.id];
    const pct = centroid ? percentiles(films.map((f) => dot(f.vector, centroid))) : null;
    films.forEach((f, i) => {
      const match = 1 - AXES.reduce((s, a) => s + Math.abs(normaliseAxis(f.axes[a]) - normaliseAxis(m.target[a])), 0) / 4;
      out[i]![m.id] = round2(pct ? 0.5 * pct[i]! + 0.5 * match : match);
    });
  }
  return out;
}
