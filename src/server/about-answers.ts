import type { EraId, Intensity, WatchWith } from '../engine/types.ts';
import type { GenreTheme } from './theme-ids.ts';

export type { GenreTheme } from './theme-ids.ts';

/**
 * The "About you" answers, stored in `profile.about` and sent by the profile and onboarding GETs.
 * Free of server code, so the client shares the type. The year of birth is apart, in `profile.birth_year`.
 */
export interface AboutYou {
  watchWith: WatchWith[];
  /** At most `MAX_LOVED_GENRES`, in the viewer's order. */
  lovedGenres: GenreTheme[];
  /** Never one of `lovedGenres`. */
  neverGenres: GenreTheme[];
  eras: EraId[];
  intensity: Intensity | null;
}

export const MAX_LOVED_GENRES = 5;
/** Films the form saves as "Loved it" ratings; they are ordinary ratings, not part of `AboutYou`. */
export const MAX_LOVED_FILMS = 3;

export const EMPTY_ABOUT: AboutYou = Object.freeze({ watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null });

/** True when nothing is answered; such answers are stored as null. */
export const isEmptyAbout = (a: AboutYou) => a.watchWith.length + a.lovedGenres.length + a.neverGenres.length + a.eras.length === 0 && a.intensity == null;
