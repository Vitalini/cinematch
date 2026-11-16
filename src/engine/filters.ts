import type { Candidate, Filters, RecommendInput } from './types.ts';

/** The highest `min_age` allowed for company "kids" (PG). */
export const KIDS_MAX_AGE = 8;
/** The `shorter` modifier asks for at least this many minutes less than the seed. */
export const SHORTER_BY_MIN = 10;

/**
 * The hard filters of a request. Loved and liked films count as seen: they shape the taste
 * vector but are never picked. A seed adds itself to the exclusions and may tighten the runtime
 * (`shorter`) or ask for films released after it (`newer`).
 */
export function buildFilters(input: RecommendInput, seed?: Candidate | null): Filters {
  const { request, profile } = input;
  let maxRuntimeMin = request.maxRuntimeMin ?? null;
  if (seed && request.seed?.modifiers.includes('shorter') && seed.runtimeMin != null) {
    const limit = seed.runtimeMin - SHORTER_BY_MIN;
    maxRuntimeMin = maxRuntimeMin == null ? limit : Math.min(maxRuntimeMin, limit);
  }
  const afterYear = seed && request.seed?.modifiers.includes('newer') && seed.year != null ? seed.year : null;
  const excludeIds = new Set([...profile.excludeIds, ...profile.likedIds]);
  if (request.seed) excludeIds.add(request.seed.filmId);
  return {
    maxRuntimeMin,
    afterYear,
    kids: request.company === 'kids',
    excludeIds,
    excludeDocumentaries: !request.includeDocumentaries && seed?.documentary !== true,
    requireMood: request.moodId != null || request.seed != null || request.axisTarget != null,
    genres: request.genres?.length ? new Set(request.genres) : null,
  };
}

/** Kids: rated PG or lower, or unrated and tagged family-friendly. */
export function kidsOk(c: Pick<Candidate, 'minAge' | 'mood'>): boolean {
  return c.minAge != null ? c.minAge <= KIDS_MAX_AGE : c.mood?.familyOk === true;
}

/** A film with an unknown runtime fails any runtime limit. */
export function passesFilters(c: Candidate, f: Filters): boolean {
  if (f.excludeIds.has(c.id)) return false;
  if (f.maxRuntimeMin != null && (c.runtimeMin == null || c.runtimeMin > f.maxRuntimeMin)) return false;
  if (f.afterYear != null && (c.year == null || c.year <= f.afterYear)) return false;
  if (f.kids && !kidsOk(c)) return false;
  if (f.excludeDocumentaries && c.documentary) return false;
  if (f.requireMood && c.mood == null) return false;
  if (f.genres && !c.genres.some((g) => f.genres!.has(g))) return false;
  return true;
}

/** The diversity-cap key of a film: its series when known, else its franchise. */
export function seriesCapKey(film: { seriesQid: string | null; franchiseQid: string | null }): string | null {
  return film.seriesQid ?? film.franchiseQid;
}

/** Orders QIDs by their numeric part, ascending (the engine's tie-break). */
export function compareQids(a: string, b: string): number {
  return Number(a.slice(1)) - Number(b.slice(1)) || (a < b ? -1 : a > b ? 1 : 0);
}
