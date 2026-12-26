import { activeNeverGenres, ceilingOf, implicitRequest, neverOk, requestCompany, withinCeiling } from './about.ts';
import { anyRule, minorRule } from './age.ts';
import { releasedIn, yearOnly } from './fresh.ts';
import type { Axes, Candidate, Filters, OriginLimit, RecommendInput, SeedModifier } from './types.ts';

/** The highest `min_age` of a film for children (PG). */
export const KIDS_MAX_AGE = 8;
/**
 * The highest estimated minimum age of a tagged film under the With-kids rule, where the viewer's
 * age is unknown. The estimate is about a year off a second tagger on average, so the cut sits a
 * year below PG.
 */
export const KIDS_TAG_MAX_AGE = KIDS_MAX_AGE - 1;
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
/** A tagged film for children stays below this normalised intensity: level 5 on the 1-5 scale. */
export const CHILD_INTENSITY_BELOW = 1;
/** Under this age the child rule needs a tagged film to be made for families; from it, family is a lean. */
export const FAMILY_REQUIRED_BELOW = 10;
/** The highest normalised intensity an unrated film may have under the teen rule: 3 on the 1-5 scale. */
export const TEEN_MAX_INTENSITY = 0.5;
/** The `shorter` modifier asks for at least this many minutes less than the seed. */
export const SHORTER_BY_MIN = 10;
/** A less widely known film is at or under this percentile of links to Wikipedia and its sister projects. */
export const LESS_KNOWN_MAX_POP = 0.75;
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
 * `faster`; see `requestAxisBounds`). The text may name a decade, a
 * year or new films, bound an axis and rule a genre
 * out. A viewer under 18, or the suitability rule of the profile, adds its rule whatever the request.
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
  const rule = profile.suitability ?? minorRule(profile.viewer);
  const never = new Set([...(profile.stated ? activeNeverGenres(profile.stated, request, seed?.genres ?? []) : []), ...(request.withoutGenres ?? [])]);
  return {
    maxRuntimeMin,
    afterYear,
    beforeYear: request.years ? request.years.to + 1 : null,
    released: request.released ?? null,
    ...requestAxisBounds(input, seed),
    kids: rule.kids || requestCompany(request, profile.stated) === 'kids',
    childAge: rule.childAge,
    teenAge: rule.teenAge,
    ...(rule.untaggedBefore && { untaggedBefore: rule.untaggedBefore }),
    excludeIds,
    onlyIds: request.onlyIds ? new Set(request.onlyIds) : null,
    excludeDocumentaries: !request.includeDocumentaries && seed?.documentary !== true,
    requireMood: request.moodId != null || request.seed != null || request.axisTarget != null,
    genres: request.genres?.length ? new Set(request.genres) : null,
    neverGenres: never.size ? never : null,
    ceiling: profile.stated && implicitRequest(request) ? ceilingOf(profile.stated.intensity) : null,
    origins: request.origins ?? [],
    maxPopPct: request.lesserKnown ? LESS_KNOWN_MAX_POP : null,
  };
}

/** The filters that every film passes. */
export const NO_FILTERS: Filters = Object.freeze({
  maxRuntimeMin: null,
  afterYear: null,
  beforeYear: null,
  released: null,
  axisMin: {},
  axisMax: {},
  kids: false,
  childAge: null,
  teenAge: null,
  excludeIds: new Set<string>(),
  onlyIds: null,
  excludeDocumentaries: false,
  requireMood: false,
  genres: null,
  neverGenres: null,
  ceiling: null,
  origins: [],
  maxPopPct: null,
});

type Suitable = Pick<Candidate, 'minAge' | 'mood' | 'genres'>;

/** A film from the tag file: its mood row carries the family flag and the estimated minimum age. */
export const tagged = (c: Suitable): c is Suitable & { mood: NonNullable<Candidate['mood']> & { family: boolean; ageMin: number } } =>
  c.mood?.family != null && c.mood.ageMin != null;
const childSafeGenres = (c: Pick<Candidate, 'genres'>) => !c.genres.some((g) => NOT_FOR_CHILDREN_GENRES.includes(g));
/** A second sign that a tagged film is made for children: a family genre bucket, or a G or PG rating. */
export const secondSignal = (c: Pick<Candidate, 'minAge' | 'genres'>) => c.genres.includes(FAMILY_GENRE) || c.minAge === G_MIN_AGE || c.minAge === KIDS_MAX_AGE;

/**
 * The rule for a film without tags: a family genre, or rated G, or animated and rated PG
 * (animation is a format, so it never admits an unrated film or one rated above PG on its own);
 * never horror or war, never rated above PG, and a mood row with tone and intensity below level 4.
 */
function untaggedFamilyFilm(c: Suitable): boolean {
  const madeForFamilies = c.genres.includes(FAMILY_GENRE) || c.minAge === G_MIN_AGE || (c.genres.includes(ANIMATION_FORMAT) && c.minAge === KIDS_MAX_AGE);
  const rated = c.minAge == null || c.minAge <= KIDS_MAX_AGE;
  const mild = c.mood != null && c.mood.axes.tone < FAMILY_AXIS_BELOW && c.mood.axes.intensity < FAMILY_AXIS_BELOW;
  return madeForFamilies && rated && mild && childSafeGenres(c);
}

/**
 * A film made for children or families (the With-kids rule). A tagged film: made for families,
 * an estimated minimum age of `KIDS_TAG_MAX_AGE` or lower, judged from memory or with a second
 * sign (`secondSignal`), never rated above PG, never horror or war, and an intensity below level 5.
 * A film without tags follows the untagged rule. Company "kids" and the kids lean of the watch
 * company read this one signal.
 */
export function familyFilm(c: Suitable): boolean {
  if (!tagged(c)) return untaggedFamilyFilm(c);
  const { mood } = c;
  return (
    mood.family &&
    mood.ageMin <= KIDS_TAG_MAX_AGE &&
    (mood.known === true || secondSignal(c)) &&
    (c.minAge == null || c.minAge <= KIDS_MAX_AGE) &&
    childSafeGenres(c) &&
    mood.axes.intensity < CHILD_INTENSITY_BELOW
  );
}

/** False when the mood row holds an estimated minimum age above `age`; a row without one sets no limit. */
const tagAgeFits = (c: Pick<Candidate, 'mood'>, age: number) => (c.mood?.ageMin ?? 0) <= age;

/**
 * The child rule at age floor `age` (under 13). A tagged film: the higher of its estimated minimum
 * age and its rating age at most `age`, never horror or war, an intensity below level 5, and
 * under 10 also made for families, judged from memory or with a second sign. A film without tags
 * follows the untagged rule; from 10 a rated film at most `age` without horror or war also passes.
 * An estimated minimum age above `age` keeps a film out even when its row holds no family flag.
 */
export function childOk(c: Suitable, age: number): boolean {
  if (!tagAgeFits(c, age)) return false;
  if (!tagged(c)) return untaggedFamilyFilm(c) || (age >= FAMILY_REQUIRED_BELOW && c.minAge != null && c.minAge <= age && childSafeGenres(c));
  const { mood } = c;
  if ((c.minAge ?? 0) > age || !childSafeGenres(c) || mood.axes.intensity >= CHILD_INTENSITY_BELOW) return false;
  return age >= FAMILY_REQUIRED_BELOW || (mood.family && (mood.known === true || secondSignal(c)));
}

/**
 * Teen rule at age floor `age`: never a film with an estimated minimum age above it. Of the rest,
 * a rated film from its minimum age (PG-13 from 13, R at 17, NC-17 never); an unrated film only
 * with a mood row, a mild intensity and no horror.
 */
export function teenOk(c: Pick<Candidate, 'minAge' | 'mood' | 'genres'>, age: number): boolean {
  if (!tagAgeFits(c, age)) return false;
  if (c.minAge != null) return c.minAge <= age;
  return c.mood != null && c.mood.axes.intensity <= TEEN_MAX_INTENSITY && !c.genres.includes('horror');
}

/**
 * A fresh-lane film without committed tags: its axes are estimates, so no suitability rule admits
 * it. The release date is not read, so the film stays out until its tags arrive.
 */
const awaitsTags = (c: Suitable & Pick<Candidate, 'lane'>) => c.lane === 'fresh' && !tagged(c);

/**
 * A film without tags that may be released on or after `day`. A date known only to the year counts
 * as the last day of that year; a film with no date at all may be new.
 */
function untaggedSince(c: Suitable & Pick<Candidate, 'releaseDate' | 'year'>, day: string): boolean {
  if (tagged(c)) return false;
  const known = c.releaseDate && !yearOnly(c.releaseDate) ? c.releaseDate : null;
  const year = c.releaseDate?.slice(0, 4) ?? c.year;
  return (known ?? (year == null ? day : `${year}-12-31`)) >= day;
}

/** A film with no stated code fails a limit in either direction: nobody can say that it is met. */
function meetsOrigin(c: Pick<Candidate, 'countryCodes' | 'languageCodes'>, { kind, codes }: OriginLimit): boolean {
  const own = (kind.startsWith('country') ? c.countryCodes : c.languageCodes) ?? [];
  return own.length > 0 && own.some((code) => codes.includes(code)) === kind.endsWith('_in');
}

/** A film with an unknown runtime fails any runtime limit. */
export function passesFilters(c: Candidate, f: Filters): boolean {
  if (f.excludeIds.has(c.id)) return false;
  if (f.onlyIds && !f.onlyIds.has(c.id)) return false;
  if (f.maxRuntimeMin != null && (c.runtimeMin == null || c.runtimeMin > f.maxRuntimeMin)) return false;
  if (f.afterYear != null && (c.year == null || c.year <= f.afterYear)) return false;
  if (f.beforeYear != null && (c.year == null || c.year >= f.beforeYear)) return false;
  if (f.released && !releasedIn(c.releaseDate, f.released)) return false;
  if (anyRule(f) && (awaitsTags(c) || (f.untaggedBefore && untaggedSince(c, f.untaggedBefore)))) return false;
  if (f.kids && !familyFilm(c)) return false;
  if (f.childAge != null && !childOk(c, f.childAge)) return false;
  if (f.teenAge != null && !teenOk(c, f.teenAge)) return false;
  if (f.excludeDocumentaries && c.documentary) return false;
  if (f.requireMood && c.mood == null) return false;
  if (f.genres && !c.genres.some((g) => f.genres!.has(g))) return false;
  if (!neverOk(c, f)) return false;
  if (f.ceiling && !withinCeiling(c, f.ceiling)) return false;
  if (!f.origins.every((limit) => meetsOrigin(c, limit))) return false;
  if (f.maxPopPct != null && (c.popPct == null || c.popPct > f.maxPopPct || c.lane === 'fresh')) return false;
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
