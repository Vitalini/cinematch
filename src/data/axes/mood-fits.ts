import { MOOD_GENRES, MOODS } from '../../engine/moods.ts';
import type { MoodId } from '../../engine/types.ts';
import { dot } from '../../engine/vector.ts';
import { percentiles } from './zero-shot.ts';

export type MoodFits = Partial<Record<MoodId, number>>;

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Share of the genre match in a mood fit; the rest is the embedding percentile. The embedding
 * alone puts a romance next to horror when its plot summary is dark; a genre bucket that stands
 * for the mood (`MOOD_GENRES`) anchors the fit to what the film is.
 */
export const GENRE_FIT_SHARE = 0.5;

/**
 * A continuous fit of every film to every mood, so a film just outside its stored top 3 still
 * ranks: `GENRE_FIT_SHARE * genre match + (1 - GENRE_FIT_SHARE) * percentile`, rounded to 0.01.
 * The genre match is 1 when one of the film's genre buckets stands for the mood; the percentile
 * is the catalog percentile of `cos(e_film, mood centroid)`. It measures what a film is about;
 * the engine adds the axis match itself. A mood without a centroid gets no entry. Reuses the
 * stored vectors, genre buckets and centroids only.
 */
export function continuousFits(films: ReadonlyArray<{ vector: ArrayLike<number>; buckets: readonly string[] }>, centroids: Partial<Record<MoodId, ArrayLike<number>>>): MoodFits[] {
  const out = films.map(() => ({}) as MoodFits);
  for (const m of MOODS) {
    const centroid = centroids[m.id];
    if (!centroid) continue;
    const genres = new Set(MOOD_GENRES[m.id]);
    percentiles(films.map((f) => dot(f.vector, centroid))).forEach((p, i) => {
      const genre = films[i]!.buckets.some((b) => genres.has(b)) ? 1 : 0;
      out[i]![m.id] = round2(GENRE_FIT_SHARE * genre + (1 - GENRE_FIT_SHARE) * p);
    });
  }
  return out;
}
