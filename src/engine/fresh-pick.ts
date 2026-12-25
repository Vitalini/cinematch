import { requestCompany } from './about.ts';
import { anyRule } from './age.ts';
import { familyFilm, passesFilters, tagged } from './filters.ts';
import { isFresh } from './fresh.ts';
import { byScore, MOOD_FIT_POOL, wellFitting } from './mmr.ts';
import { scoreCandidate, type Scored, type ScoringContext } from './score.ts';
import type { Candidate, Filters, FreshFigures, FreshScore, NoFreshPick, RecommendInput, RecommendResult } from './types.ts';
import { requestFocus } from './weights.ts';

/** The ranked picks a page shows; a shorter list gets no fresh pick. */
const FULL_LIST = 5;
/** The well-fitting sets a bare mood ranks (`moodFitSets`). The second serves only when no film is left at the first. */
const SET_SIZES = [MOOD_FIT_POOL, 3 * MOOD_FIT_POOL] as const;

/**
 * Why a request gets no fresh pick before any fresh film is read, or null when it may have one.
 * Only the bare mood of an adult does. `picked` holds the ranked picks in order.
 */
export function noFreshPick({ request, profile, today }: RecommendInput, filters: Filters, picked: readonly Candidate[]): Exclude<NoFreshPick, 'no-film'> | null {
  const { stated } = profile;
  if (!today) return 'no-date';
  if (!request.moodId) return 'no-mood';
  if (request.seed) return 'seed';
  if (request.onlyIds) return 'person';
  if (request.namesTopic || request.genres?.length || request.namedGenres?.length || requestFocus(request) !== 'mood') return 'topic';
  if (request.years || request.released) return 'years';
  // Kids among the watch company count also when the request names another company.
  if (requestCompany(request, stated) === 'kids' || stated?.watchWith.includes('kids')) return 'kids';
  if (anyRule(filters)) return 'minor';
  if (stated?.eras.length && !stated.eras.includes('2010s_now')) return 'eras';
  if (picked.length !== FULL_LIST) return 'short-list';
  if (picked.slice(0, 2).some((c) => isFresh(c.releaseDate, today))) return 'covered';
  return null;
}

/**
 * The rank of a film's figure in [0, 1] among the films of the cohort that have one, by the formula
 * of the catalog percentiles (`percentiles` in the tagger, which the engine may not import): equal
 * figures share their mean rank, and a figure alone gets 0.5. A film without a figure gets the
 * lowest rank present, 0 when no film has one, and never null: null would also switch off the
 * novelty term.
 */
export function peerRank(figures: ReadonlyArray<number | null>): (figure: number | null) => number {
  const known = figures.filter((f) => f != null);
  const rank = (figure: number) => {
    if (known.length === 1) return 0.5;
    const below = known.filter((f) => f < figure).length;
    const equal = known.filter((f) => f === figure).length;
    return (2 * below + equal - 1) / 2 / (known.length - 1);
  };
  const lowest = known.length ? rank(Math.min(...known)) : 0;
  return (figure) => (figure == null ? lowest : rank(figure));
}

export interface FreshPool {
  input: RecommendInput;
  filters: Filters;
  /** The ranked picks: none of them is chosen again. */
  picked: readonly Candidate[];
  /** The candidates the ranking retrieved and filtered, with its own scores. */
  scored: readonly Scored[];
  /** The scoring context of that ranking, with its catalog scales. Another context would score taste on another scale. */
  ctx: ScoringContext;
  fresh: readonly Candidate[];
  cohort: readonly FreshFigures[];
}

const shown = ({ candidate, score, components }: Scored): FreshScore => ({ filmId: candidate.id, score, components });

/**
 * The fresh film for a request that `noFreshPick` lets through. A film qualifies when its mood
 * component reaches the lowest one among the best 30 ranked candidates, and among the best 90 only
 * when no film is left at 30. The present score then chooses, with popularity and quality ranked
 * among the fresh films: a new film has had no time for the figures of an old one.
 */
export function chooseFresh({ input, filters, picked, scored, ctx, fresh, cohort }: FreshPool): Pick<RecommendResult, 'freshPick' | 'noFreshPick' | 'freshLeft'> {
  const ranked = new Set(picked.map((c) => c.id));
  const popularity = peerRank(cohort.map((f) => f.views30d));
  const quality = peerRank(cohort.map((f) => f.quality));
  const films = fresh
    .filter((c) => isFresh(c.releaseDate, input.today!) && tagged(c) && passesFilters(c, filters) && !familyFilm(c) && !ranked.has(c.id))
    .map((c) => scoreCandidate({ ...c, popPct: popularity(c.views30d), qualityPct: quality(c.quality) }, ctx))
    .sort(byScore);
  const sets = SET_SIZES.map((size) => {
    const floor = Math.min(...wellFitting(scored, size).map((s) => s.components.mood));
    return { size, left: films.filter((s) => s.components.mood >= floor) };
  });
  const freshLeft = sets.map((s) => s.left.length);
  const set = sets.find((s) => s.left.length > 0);
  if (!set) return { noFreshPick: 'no-film', freshLeft };
  const [winner, second] = set.left;
  return { freshPick: { ...shown(winner!), setSize: set.size, runnerUp: second ? shown(second) : null }, freshLeft };
}
