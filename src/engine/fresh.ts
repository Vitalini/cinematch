import type { ReleaseWindow } from './types.ts';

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
