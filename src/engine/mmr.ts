import { compareQids, seriesCapKey } from './filters.ts';
import type { Candidate } from './types.ts';
import { round6, type Scored } from './score.ts';
import { dot } from './vector.ts';
import type { Weights } from './weights.ts';

/** Higher score first; ties by QID, ascending. */
export const byScore = (a: Scored, b: Scored) => b.score - a.score || compareQids(a.candidate.id, b.candidate.id);

/** True when taking `s` would put a third film of one series or one primary genre into `picked`. */
export function breaksCap(s: Scored, picked: readonly Scored[], weights: Weights): boolean {
  const series = seriesCapKey(s.candidate);
  const genre = s.candidate.primaryGenre;
  let sameSeries = 0;
  let sameGenre = 0;
  for (const p of picked) {
    if (series != null && seriesCapKey(p.candidate) === series) sameSeries++;
    if (genre != null && p.candidate.primaryGenre === genre) sameGenre++;
  }
  return sameSeries >= weights.maxPerSeries || sameGenre >= weights.maxPerGenre;
}

/**
 * Maximal marginal relevance over the top `mmrPool` films by score:
 * picks `argmax lambda * score - (1 - lambda) * max cos(e_i, e_picked)`, skipping any film that
 * breaks a cap. Returns fewer than `k` films rather than break a cap.
 */
export function selectDiverse(scored: readonly Scored[], k: number, weights: Weights): Scored[] {
  const pool = [...scored].sort(byScore).slice(0, weights.mmrPool);
  const maxSim = new Array<number>(pool.length).fill(0);
  const taken = new Array<boolean>(pool.length).fill(false);
  const picked: Scored[] = [];
  while (picked.length < k) {
    let best = -1;
    let bestValue = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      if (taken[i] || breaksCap(pool[i]!, picked, weights)) continue;
      const value = round6(weights.mmrLambda * pool[i]!.score - (1 - weights.mmrLambda) * maxSim[i]!);
      // Pool order already breaks ties by score, then QID.
      if (value > bestValue) {
        best = i;
        bestValue = value;
      }
    }
    if (best < 0) break;
    taken[best] = true;
    const chosen = pool[best]!;
    picked.push(chosen);
    for (let i = 0; i < pool.length; i++) {
      if (!taken[i]) maxSim[i] = Math.max(maxSim[i]!, dot(pool[i]!.candidate.embedding, chosen.candidate.embedding));
    }
  }
  return picked;
}

/**
 * Films a bare mood request counts as fitting well: the best this many by the mood component
 * (ties at the cut included). Taste may order films inside this set but never brings one in.
 */
export const MOOD_FIT_POOL = 30;

/** The films of `scored` that fit the request well: the best `MOOD_FIT_POOL` by the mood component, with ties. */
export function wellFitting(scored: readonly Scored[]): Scored[] {
  const moods = scored.map((s) => s.components.mood).sort((a, b) => b - a);
  const floor = moods[Math.min(MOOD_FIT_POOL, moods.length) - 1] ?? -Infinity;
  return scored.filter((s) => s.components.mood >= floor);
}

/** Liked films a profile needs before one pick is kept close to its taste. */
export const TASTE_PICK_MIN_LIKED = 3;

/**
 * Keeps one taste-driven pick. MMR can push out every film close to a liked one when the
 * request pulls elsewhere (a hide reshuffles the list, and the next taste film loses on
 * diversity). With at least `TASTE_PICK_MIN_LIKED` liked films and no pick close to any of
 * them (`isClose`), the last pick gives way to the best-scored film of the MMR pool that
 * is that close and keeps the caps. The caller passes only films that may be picked: for a
 * bare mood that is the well-fitting set (`wellFitting`), so a taste pick never trades the
 * mood away. Without such a film the picks stay as they are.
 */
export function keepTastePick(
  picked: readonly Scored[],
  scored: readonly Scored[],
  liked: readonly Candidate[],
  weights: Weights,
  isClose: (c: Candidate, liked: Candidate) => boolean,
): Scored[] {
  if (liked.length < TASTE_PICK_MIN_LIKED || picked.length === 0) return [...picked];
  const close = (s: Scored) => liked.some((l) => l.id !== s.candidate.id && isClose(s.candidate, l));
  if (picked.some(close)) return [...picked];
  const kept = picked.slice(0, -1);
  const swap = [...scored]
    .sort(byScore)
    .slice(0, weights.mmrPool)
    .find((s) => close(s) && !picked.includes(s) && !breaksCap(s, kept, weights));
  return swap ? [...kept, swap] : [...picked];
}
