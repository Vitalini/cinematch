import { compareQids, seriesCapKey } from './filters.ts';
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
