import { activeNeverGenres, ceilingOf, implicitRequest, neverOk, requestCompany, withinCeiling } from './about.ts';
import { minorRule } from './age.ts';
import type { Axes, Candidate, Filters, RecommendInput, SeedModifier } from './types.ts';

/** The highest `min_age` of a film for children (PG). */
export const KIDS_MAX_AGE = 8;
/** The `min_age` of a film rated G. */
export const G_MIN_AGE = 0;
/** The genre bucket of films made for children or families. */
export const FAMILY_GENRE = 'family';
/** The format flag that counts as made for families only next to a family bucket or a G or PG rating. */
export const ANIMATION_FORMAT = 'animation';
/** Genre buckets a film for children never has. */
export const NOT_FOR_CHILDREN_GENRES: readonly string[] = ['horror', 'war'];
/** A film for children stays below this normalised tone and intensity: level 4 on the 1-5 scale. */
export const FAMILY_AXIS_BELOW = 0.75;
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
 * Axis bounds of a request: the text's own (`axisBounds`), then the seed's: `lighter` needs a
 * lighter tone than the seed, `darker` a darker one and `faster` a faster pace. A seed without a
 * mood row sets no bound. Where both bound an axis, the tighter bound holds.
 */
export function requestAxisBounds(input: RecommendInput, seed?: Candidate | null): Pick<Filters, 'axisMin' | 'axisMax'> {
  const axisMin: Partial<Axes> = {};
  const axisMax: Partial<Axes> = {};
  for (const [axis, { min, max }] of Object.entries(input.request.axisBounds ?? {}) as Array<[keyof Axes, { min?: number; max?: number }]>) {
    if (min != null) axisMin[axis] = min;
    if (max != null) axisMax[axis] = max;
  }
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
 * `faster`; see `requestAxisBounds`). The text may name a decade, bound an axis and rule a genre
 * out. A viewer under 18 adds the rule for their age, whatever the request.
 */
export function buildFilters(input: RecommendInput, seed?: Candidate | null): Filters {
  const { request, profile } = input;
  let maxRuntimeMin = request.maxRuntimeMin ?? null;
  if (seed && request.seed?.modifiers.includes('shorter') && seed.runtimeMin != null) {
    const limit = seed.runtimeMin - SHORTER_BY_MIN;
    maxRuntimeMin = maxRuntimeMin == null ? limit : Math.min(maxRuntimeMin, limit);
  }
  const newerThan = seed && request.seed?.modifiers.includes('newer') && seed.year != null ? seed.year : null;
  const afterYear = request.years ? Math.max(request.years.from - 1, newerThan ?? -Infinity) : newerThan;
  const excludeIds = new Set([...profile.excludeIds, ...profile.likedIds, ...(request.excludeIds ?? [])]);
  if (request.seed) excludeIds.add(request.seed.filmId);
  const rule = minorRule(profile.viewer);
  const never = new Set([...(profile.stated ? activeNeverGenres(profile.stated, request, seed?.genres ?? []) : []), ...(request.withoutGenres ?? [])]);
  return {
    maxRuntimeMin,
    afterYear,
    beforeYear: request.years ? request.years.to + 1 : null,
    ...requestAxisBounds(input, seed),
    kids: requestCompany(request, profile.stated) === 'kids' || rule.kids,
    teenAge: rule.teenAge,
    excludeIds,
    onlyIds: request.onlyIds ? new Set(request.onlyIds) : null,
    excludeDocumentaries: !request.includeDocumentaries && seed?.documentary !== true,
    requireMood: request.moodId != null || request.seed != null || request.axisTarget != null,
    genres: request.genres?.length ? new Set(request.genres) : null,
    neverGenres: never.size ? never : null,
    ceiling: profile.stated && implicitRequest(request) ? ceilingOf(profile.stated.intensity) : null,
  };
}

/**
 * A film made for children or families: a family genre, or rated G, or animated and rated PG
 * (animation is a format, so it never admits an unrated film or one rated above PG on its own);
 * never horror or war, never rated above PG, and a mood row with tone and intensity below level 4.
 * Company "kids", a viewer under 13 and the kids lean of the watch company all read this one signal.
 */
export function familyFilm(c: Pick<Candidate, 'minAge' | 'mood' | 'genres'>): boolean {
  const madeForFamilies = c.genres.includes(FAMILY_GENRE) || c.minAge === G_MIN_AGE || (c.genres.includes(ANIMATION_FORMAT) && c.minAge === KIDS_MAX_AGE);
  const rated = c.minAge == null || c.minAge <= KIDS_MAX_AGE;
  const mild = c.mood != null && c.mood.axes.tone < FAMILY_AXIS_BELOW && c.mood.axes.intensity < FAMILY_AXIS_BELOW;
  return madeForFamilies && rated && mild && !c.genres.some((g) => NOT_FOR_CHILDREN_GENRES.includes(g));
}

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
  if (f.onlyIds && !f.onlyIds.has(c.id)) return false;
  if (f.maxRuntimeMin != null && (c.runtimeMin == null || c.runtimeMin > f.maxRuntimeMin)) return false;
  if (f.afterYear != null && (c.year == null || c.year <= f.afterYear)) return false;
  if (f.beforeYear != null && (c.year == null || c.year >= f.beforeYear)) return false;
  if (f.kids && !familyFilm(c)) return false;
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
