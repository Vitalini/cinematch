import { activeNeverGenres, ceilingOf, implicitRequest, neverOk, withinCeiling } from './about.ts';
import { familyLeaning, minorRule } from './age.ts';
import type { Axes, Candidate, Filters, RecommendInput, SeedModifier } from './types.ts';

/** The highest `min_age` allowed for company "kids" (PG). */
export const KIDS_MAX_AGE = 8;
/** The highest normalised intensity an unrated film may have under the teen rule: 3 on the 1-5 scale. */
export const TEEN_MAX_INTENSITY = 0.5;
/** The `shorter` modifier asks for at least this many minutes less than the seed. */
export const SHORTER_BY_MIN = 10;
/**
 * Half a step on the 1-5 axis scale, normalised. Axis values are whole steps, so a bound this far
 * past the seed admits every film at least one step lighter, darker or faster, and nothing level.
 */
export const AXIS_STEP_MARGIN = 0.125;

/** The axis a modifier constrains relative to the seed, and the direction. */
const MODIFIER_BOUND: Partial<Record<SeedModifier, { axis: keyof Axes; dir: 'min' | 'max' }>> = {
  lighter: { axis: 'tone', dir: 'max' },
  darker: { axis: 'tone', dir: 'min' },
  faster: { axis: 'pace', dir: 'min' },
};

/**
 * Axis bounds of a seed request: `lighter` needs a lighter tone than the seed, `darker` a darker
 * one and `faster` a faster pace. A seed without a mood row sets no bound.
 */
export function seedAxisBounds(input: RecommendInput, seed?: Candidate | null): Pick<Filters, 'axisMin' | 'axisMax'> {
  const axisMin: Partial<Axes> = {};
  const axisMax: Partial<Axes> = {};
  const modifiers = input.request.seed?.modifiers ?? [];
  if (!seed?.mood) return { axisMin, axisMax };
  for (const m of modifiers) {
    const bound = MODIFIER_BOUND[m];
    if (!bound) continue;
    const v = seed.mood.axes[bound.axis];
    if (bound.dir === 'max') axisMax[bound.axis] = Math.min(axisMax[bound.axis] ?? 1, v - AXIS_STEP_MARGIN);
    else axisMin[bound.axis] = Math.max(axisMin[bound.axis] ?? 0, v + AXIS_STEP_MARGIN);
  }
  return { axisMin, axisMax };
}

/**
 * The hard filters of a request. Loved and liked films count as seen: they shape the taste
 * vector but are never picked. A seed adds itself to the exclusions and may tighten the runtime
 * (`shorter`), ask for films released after it (`newer`) or bound an axis (`lighter`, `darker`,
 * `faster`; see `seedAxisBounds`). A viewer under 18 adds the rule for their age, whatever the request.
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
  const rule = minorRule(profile.viewer);
  const never = profile.stated ? activeNeverGenres(profile.stated, request, seed?.genres ?? []) : [];
  return {
    maxRuntimeMin,
    afterYear,
    ...seedAxisBounds(input, seed),
    kids: request.company === 'kids' || rule.kids,
    teenAge: rule.teenAge,
    excludeIds,
    excludeDocumentaries: !request.includeDocumentaries && seed?.documentary !== true,
    requireMood: request.moodId != null || request.seed != null || request.axisTarget != null,
    genres: request.genres?.length ? new Set(request.genres) : null,
    neverGenres: never.length ? new Set(never) : null,
    namedGenres: never.length ? new Set([...(request.namedGenres ?? []), ...(request.genres ?? [])]) : null,
    ceiling: profile.stated && implicitRequest(request) ? ceilingOf(profile.stated.intensity) : null,
  };
}

/** Kids: rated PG or lower, or unrated and tagged family-friendly. */
export function kidsOk(c: Pick<Candidate, 'minAge' | 'mood'>): boolean {
  return c.minAge != null ? c.minAge <= KIDS_MAX_AGE : c.mood?.familyOk === true;
}

/**
 * A family film: what a child's own profile gets and prefers, a film that passes the kids rule
 * and has a family-leaning genre (`familyLeaning`, the signal of `kidsFamily`). The kids lean
 * of the watch company targets these films.
 */
export const familyFilm = (c: Pick<Candidate, 'minAge' | 'mood' | 'genres'>) => kidsOk(c) && familyLeaning(c);

/**
 * Teen rule at age floor `age`: a rated film from its minimum age (PG-13 from 13, R at 17, NC-17
 * never); an unrated film only with a mood row, a mild intensity and no horror.
 */
export function teenOk(c: Pick<Candidate, 'minAge' | 'mood' | 'genres'>, age: number): boolean {
  if (c.minAge != null) return c.minAge <= age;
  return c.mood != null && c.mood.axes.intensity <= TEEN_MAX_INTENSITY && !c.genres.includes('horror');
}

/** A film with an unknown runtime fails any runtime limit. */
export function passesFilters(c: Candidate, f: Filters): boolean {
  if (f.excludeIds.has(c.id)) return false;
  if (f.maxRuntimeMin != null && (c.runtimeMin == null || c.runtimeMin > f.maxRuntimeMin)) return false;
  if (f.afterYear != null && (c.year == null || c.year <= f.afterYear)) return false;
  if (f.kids && !kidsOk(c)) return false;
  if (f.teenAge != null && !teenOk(c, f.teenAge)) return false;
  if (f.excludeDocumentaries && c.documentary) return false;
  if (f.requireMood && c.mood == null) return false;
  if (f.genres && !c.genres.some((g) => f.genres!.has(g))) return false;
  if (!neverOk(c, f)) return false;
  if (f.ceiling && !withinCeiling(c, f.ceiling)) return false;
  for (const [k, min] of Object.entries(f.axisMin)) if (!c.mood || c.mood.axes[k as keyof Axes] < min) return false;
  for (const [k, max] of Object.entries(f.axisMax)) if (!c.mood || c.mood.axes[k as keyof Axes] > max) return false;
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
