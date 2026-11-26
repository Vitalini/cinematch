/** Minimum viewer age implied by an MPA rating. Unknown or missing ratings stay null. */
const MIN_AGE: Record<string, number> = { G: 0, PG: 8, 'PG-13': 13, R: 17, 'NC-17': 18 };

export function minAgeFor(rating: string | null | undefined): number | null {
  return rating != null && rating in MIN_AGE ? MIN_AGE[rating]! : null;
}

export { seriesCapKey } from '../engine/filters.ts';
