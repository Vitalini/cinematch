import { familyLeaning, priorShrink } from './age.ts';
import type { Candidate, Ceiling, Company, EraId, Filters, Intensity, RecommendRequest, StatedTaste, WatchWith } from './types.ts';
import { requestFocus, type Weights } from './weights.ts';

/**
 * The "About you" answers as the engine reads them. Pure and free of server code, so the client
 * shares the lists.
 */

export const COMPANIES = ['solo', 'couple', 'kids'] as const satisfies readonly Company[];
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
 * The company the answers preset when a request names none: Kids alone gives "kids", Partner alone
 * "couple", and anything else (Alone, Friends, several answers or none) "solo".
 */
export function presetCompany(watchWith: readonly WatchWith[]): Company {
  if (watchWith.length !== 1) return 'solo';
  return watchWith[0] === 'kids' ? 'kids' : watchWith[0] === 'partner' ? 'couple' : 'solo';
}

/** The company a request is for: the one it names, else the one the answers preset. A named company wins for that request only. */
export const requestCompany = (request: Pick<RecommendRequest, 'company'>, stated: StatedTaste | undefined): Company => request.company ?? presetCompany(stated?.watchWith ?? []);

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

/** A film with an active never genre, among its genres or its wider kinds, fails, whatever other genre it has: only naming that genre lifts it. */
export function neverOk(c: Pick<Candidate, 'genres' | 'kinds'>, { neverGenres }: Pick<Filters, 'neverGenres'>): boolean {
  return !neverGenres || ![...c.genres, ...(c.kinds ?? [])].some((g) => neverGenres.has(g));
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
  /** The watch company that leans, or empty when no partner or friends answer leans. */
  watchWith: readonly WatchWith[];
  /** `aboutCompany`, not faded: who watches is context, not taste. */
  companyWeight: number;
  /** Half of `aboutKids` for Kids among other company on a request that names no company, else 0; not faded. */
  kidsWeight: number;
}

const PARTNER: readonly WatchWith[] = ['partner'];

/**
 * The stated priors of a request that names no topic, fading as ratings arrive (`aboutHalfRatings`
 * films halve them); null when no answer adds a term, so the score stays as it was. The company
 * leans follow the company the request is for and count once. With no company named, every
 * partner or friends answer leans and Kids among other company adds half the kids lean (Kids
 * alone presets the kids filter). A named couple keeps the lean of a partner answer only. Kids, a
 * hard filter, and a named solo, which sets the answers aside for that request, add none.
 */
export function statedPrior(stated: StatedTaste, request: RecommendRequest, ratedCount: number, weights: Pick<Weights, 'aboutGenre' | 'aboutEra' | 'aboutCompany' | 'aboutKids' | 'aboutHalfRatings'>): StatedPrior | null {
  if (!implicitRequest(request)) return null;
  const company = requestCompany(request, stated);
  const answersLean = company === 'solo' && request.company == null;
  const watchWith =
    company === 'couple' ? (stated.watchWith.includes('partner') ? PARTNER : []) : answersLean && stated.watchWith.some((w) => w === 'partner' || w === 'friends') ? stated.watchWith : [];
  const kidsWeight = answersLean && stated.watchWith.includes('kids') ? weights.aboutKids / 2 : 0;
  if (stated.lovedGenres.length + stated.eras.length + watchWith.length === 0 && kidsWeight === 0) return null;
  const shrink = priorShrink(ratedCount, weights.aboutHalfRatings);
  return { lovedGenres: stated.lovedGenres, genreWeight: weights.aboutGenre * shrink, eras: stated.eras, eraWeight: weights.aboutEra * shrink, watchWith, companyWeight: weights.aboutCompany, kidsWeight };
}
