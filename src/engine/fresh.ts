import { implicitRequest } from './about.ts';
import { byScore } from './mmr.ts';
import type { Scored, ScoringContext } from './score.ts';
import type { RecommendInput, ReleaseWindow } from './types.ts';

/** A film is fresh for this many years (24 months) after its release. */
const FRESH_YEARS = 2;

/** The first and the last release day that count as fresh on `today`, both inclusive (`YYYY-MM-DD`). */
export function freshWindow(today: string): ReleaseWindow {
  const monthDay = today.slice(4);
  // Two years before a leap year is never a leap year, so 29 February starts on the 28th.
  return { from: `${Number(today.slice(0, 4)) - FRESH_YEARS}${monthDay === '-02-29' ? '-02-28' : monthDay}`, to: today };
}

/** A stored 1 January stands for a date known only to the year. */
export const yearOnly = (releaseDate: string): boolean => releaseDate.endsWith('-01-01');

/** Released inside a window, by a date that is more than a year. */
export const releasedIn = (releaseDate: string | null, { from, to }: ReleaseWindow): boolean =>
  releaseDate != null && !yearOnly(releaseDate) && releaseDate >= from && releaseDate <= to;

/** Released in the 24 months before `today` and not after it, by a date that is more than a year. */
export const isFresh = (releaseDate: string | null, today: string): boolean => releasedIn(releaseDate, freshWindow(today));

/** The size of the well-fitting set whose median a fresh film must reach. */
export const FRESH_FIT_SET = 30;

/**
 * Whether a request may keep one place for a fresh film. Off when it names years, a
 * release window, a seed, a person's films or a topic, and when the stated eras leave out the newest one.
 */
export function keepsFreshPlace({ request, profile }: Pick<RecommendInput, 'request' | 'profile'>): boolean {
  const eras = profile.stated?.eras ?? [];
  return !request.years && !request.released && !request.seed && !request.onlyIds && implicitRequest(request) && (eras.length === 0 || eras.includes('2010s_now'));
}

/** What the fit test compares: the mood component, or quality for a request without a mood or a feel. */
export const freshMeasure = (ctx: Pick<ScoringContext, 'target' | 'moodVector'>) => (ctx.target || ctx.moodVector ? 'mood' : 'quality');

/** The middle value, or the mean of the two middle ones; infinite for no values, so nothing reaches it. */
function median(values: readonly number[]): number {
  if (values.length === 0) return Infinity;
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return (sorted[Math.ceil(half) - 1]! + sorted[Math.floor(half)]!) / 2;
}

/**
 * The films of `fresh` that fit the request at least as well as the median film of `fitting` (its
 * well-fitting set), in score order. The whole score is not compared: its quality and popularity
 * terms hold new films back.
 */
export function qualifyingFresh(fresh: readonly Scored[], fitting: readonly Scored[], measure: ReturnType<typeof freshMeasure>): Scored[] {
  const floor = median(fitting.map((s) => s.components[measure]));
  return fresh.filter((s) => s.components[measure] >= floor).sort(byScore);
}
