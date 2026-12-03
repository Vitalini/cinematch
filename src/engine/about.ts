import { familyLeaning, priorShrink } from './age.ts';
import type { Candidate, Ceiling, EraId, Filters, Intensity, RecommendRequest, StatedTaste, WatchWith } from './types.ts';
import { requestFocus, type Weights } from './weights.ts';

/**
 * The "About you" answers as the engine reads them. Pure and free of server code, so the client
 * shares the lists.
 */

export const WATCH_WITH: readonly WatchWith[] = ['alone', 'partner', 'kids', 'friends'];
export const ERA_IDS: readonly EraId[] = ['classics', '1970s_80s', '1990s_2000s', '2010s_now'];
export const INTENSITIES: readonly Intensity[] = ['gentle', 'some_tension', 'anything'];

/** The release years of each era, both ends included; null means open. */
export const ERA_YEARS: Readonly<Record<EraId, { from: number | null; to: number | null }>> = {
  classics: { from: null, to: 1969 },
  '1970s_80s': { from: 1970, to: 1989 },
  '1990s_2000s': { from: 1990, to: 2009 },
  '2010s_now': { from: 2010, to: null },
};

/** The era of a release year, or null for an unknown year. */
export function eraOf(year: number | null): EraId | null {
  if (year == null) return null;
  return ERA_IDS.find((id) => (ERA_YEARS[id].from ?? -Infinity) <= year && year <= (ERA_YEARS[id].to ?? Infinity)) ?? null;
}

/**
 * A request that names no topic: a mood, or text that only says how a film should feel. The
 * stated priors, the intensity ceiling and the age priors act only on these; anything the
 * request names wins over what the viewer said once.
 */
export const implicitRequest = (request: RecommendRequest) => requestFocus(request) === 'mood' && !request.namesTopic;

/**
 * The never genres that apply to a request: the stored list minus the genres the request lifts,
 * that is the genres its text names, its genre filter, and the seed film's own genres.
 */
export function activeNeverGenres(stated: StatedTaste, request: RecommendRequest, seedGenres: readonly string[]): string[] {
  const lifted = new Set([...(request.namedGenres ?? []), ...(request.genres ?? []), ...seedGenres]);
  return stated.neverGenres.filter((g) => !lifted.has(g));
}

/** A film with an active never genre fails, unless it also has a genre the request names. */
export function neverOk(c: Pick<Candidate, 'genres'>, f: Pick<Filters, 'neverGenres' | 'namedGenres'>): boolean {
  if (!f.neverGenres || !c.genres.some((g) => f.neverGenres!.has(g))) return true;
  return c.genres.some((g) => f.namedGenres?.has(g));
}

/** The highest normalised intensity each ceiling keeps: level 2 of 5 for Gentle, level 4 for Some tension. */
export const INTENSITY_MAX: Readonly<Record<Ceiling, number>> = { gentle: 0.25, some_tension: 0.75 };
/** Genres a film without a mood row must not have to pass Gentle. */
export const INTENSE_GENRES: readonly string[] = ['horror', 'thriller', 'crime', 'war'];

/** The ceiling an intensity answer sets; "Anything" and no answer set none. */
export const ceilingOf = (intensity: Intensity | null): Ceiling | null => (intensity === 'gentle' || intensity === 'some_tension' ? intensity : null);

/**
 * A film with a mood row passes by its intensity. One without passes Gentle only with a
 * family-leaning genre and no intense genre, and Some tension when it is not horror.
 */
export function withinCeiling(c: Pick<Candidate, 'mood' | 'genres'>, ceiling: Ceiling): boolean {
  if (c.mood) return c.mood.axes.intensity <= INTENSITY_MAX[ceiling];
  if (ceiling === 'some_tension') return !c.genres.includes('horror');
  return familyLeaning(c) && !c.genres.some((g) => INTENSE_GENRES.includes(g));
}

/** The stated priors of one request: the score terms the answers add, each already faded by the ratings. */
export interface StatedPrior {
  /** In the viewer's order; empty for no loved-genre term. */
  lovedGenres: readonly string[];
  /** `aboutGenre × shrink`. */
  genreWeight: number;
  /** Empty for no liked-era term. */
  eras: readonly EraId[];
  /** `aboutEra × shrink`. */
  eraWeight: number;
  /** The watch company, or empty when no partner or friends answer leans. */
  watchWith: readonly WatchWith[];
  /** `aboutCompany`, not faded: who watches is context, not taste. */
  companyWeight: number;
  /** `aboutKids` when kids are the only company, half with other company, 0 without kids; not faded. */
  kidsWeight: number;
}

/**
 * The stated priors of a request that names no topic, fading as ratings arrive (`aboutHalfRatings`
 * films halve them); null when no answer adds a term, so the score stays as it was. The company
 * and kids leans apply only to a solo request: a request for a couple or kids already says who watches.
 */
export function statedPrior(stated: StatedTaste, request: RecommendRequest, ratedCount: number, weights: Pick<Weights, 'aboutGenre' | 'aboutEra' | 'aboutCompany' | 'aboutKids' | 'aboutHalfRatings'>): StatedPrior | null {
  if (!implicitRequest(request)) return null;
  const solo = request.company === 'solo';
  const watchWith = solo && stated.watchWith.some((w) => w === 'partner' || w === 'friends') ? stated.watchWith : [];
  const kidsWeight = solo && stated.watchWith.includes('kids') ? weights.aboutKids / (stated.watchWith.length > 1 ? 2 : 1) : 0;
  if (stated.lovedGenres.length + stated.eras.length + watchWith.length === 0 && kidsWeight === 0) return null;
  const shrink = priorShrink(ratedCount, weights.aboutHalfRatings);
  return { lovedGenres: stated.lovedGenres, genreWeight: weights.aboutGenre * shrink, eras: stated.eras, eraWeight: weights.aboutEra * shrink, watchWith, companyWeight: weights.aboutCompany, kidsWeight };
}
