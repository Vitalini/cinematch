import { implicitRequest } from './about.ts';
import { byScore } from './mmr.ts';
import type { Scored, ScoringContext } from './score.ts';
import type { RecommendInput } from './types.ts';

/** A film is fresh for this many years (24 months) after its release. */
const FRESH_YEARS = 2;

/** The first and the last release day that count as fresh on `today`, both inclusive (`YYYY-MM-DD`). */
export function freshWindow(today: string): { from: string; to: string } {
  const monthDay = today.slice(4);
  // Two years before a leap year is never a leap year, so 29 February starts on the 28th.
  return { from: `${Number(today.slice(0, 4)) - FRESH_YEARS}${monthDay === '-02-29' ? '-02-28' : monthDay}`, to: today };
}

/** A stored 1 January stands for a date known only to the year. */
export const yearOnly = (releaseDate: string): boolean => releaseDate.endsWith('-01-01');

/** Released in the 24 months before `today` and not after it, by a date that is more than a year. */
export function isFresh(releaseDate: string | null, today: string): boolean {
  if (releaseDate == null || yearOnly(releaseDate)) return false;
  const { from, to } = freshWindow(today);
  return releaseDate >= from && releaseDate <= to;
}

/** The size of the well-fitting set whose lowest member a fresh film must reach. */
export const FRESH_FIT_SET = 30;

/**
 * Whether a request may keep one place for a fresh film. Off when it names years, a seed, a
 * person's films or a topic, and when the stated eras leave out the newest one.
 */
export function keepsFreshPlace({ request, profile }: Pick<RecommendInput, 'request' | 'profile'>): boolean {
  const eras = profile.stated?.eras ?? [];
  return !request.years && !request.seed && !request.onlyIds && implicitRequest(request) && (eras.length === 0 || eras.includes('2010s_now'));
}

/** What the fit test compares: the mood component, or quality for a request without a mood or a feel. */
export const freshMeasure = (ctx: Pick<ScoringContext, 'target' | 'moodVector'>) => (ctx.target || ctx.moodVector ? 'mood' : 'quality');

/**
 * The films of `fresh` that fit the request at least as well as the weakest film of `fitting` (its
 * well-fitting set), in score order. The whole score is not compared: its quality and popularity
 * terms hold new films back.
 */
export function qualifyingFresh(fresh: readonly Scored[], fitting: readonly Scored[], measure: ReturnType<typeof freshMeasure>): Scored[] {
  const floor = Math.min(...fitting.map((s) => s.components[measure]));
  return fresh.filter((s) => s.components[measure] >= floor).sort(byScore);
}
