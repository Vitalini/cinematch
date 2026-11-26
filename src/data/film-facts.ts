/** Minimum viewer age implied by an MPA rating. Unknown or missing ratings stay null. */
const MIN_AGE: Record<string, number> = { G: 0, PG: 8, 'PG-13': 13, R: 17, 'NC-17': 18 };

export function minAgeFor(rating: string | null | undefined): number | null {
  return rating != null && rating in MIN_AGE ? MIN_AGE[rating]! : null;
}

/** The diversity-cap key of a film: its series when known, else its franchise. */
export function seriesCapKey(film: { seriesQid: string | null; franchiseQid: string | null }): string | null {
  return film.seriesQid ?? film.franchiseQid;
}
