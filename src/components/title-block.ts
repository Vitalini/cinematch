import { normalisePoint } from '../engine/moods.ts';
import type { Axes } from '../engine/types.ts';
import { axisLevel, type AxisLevel } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';

export type ColourFamily = 'warm' | 'rose' | 'blue' | 'violet' | 'green';
export type Depth = 'light' | 'mid' | 'deep';

/** The colour family of each genre bucket, for the film scenes; a bucket not listed here (sport) is neutral. */
const FAMILY_OF: Partial<Record<string, ColourFamily>> = {
  comedy: 'warm',
  animation: 'warm',
  family: 'warm',
  adventure: 'warm',
  drama: 'rose',
  romance: 'rose',
  biography: 'rose',
  music: 'rose',
  thriller: 'blue',
  crime: 'blue',
  action: 'blue',
  horror: 'blue',
  war: 'blue',
  mystery: 'blue',
  science_fiction: 'violet',
  fantasy: 'violet',
  documentary: 'green',
  history: 'green',
  western: 'green',
};

const DEPTH_OF: Record<AxisLevel, Depth> = { low: 'light', mid: 'mid', high: 'deep' };

/** The colour family of a genre, or null for no genre and for a genre without a family. */
export const colourFamily = (genre: string | null | undefined): ColourFamily | null => (genre && Object.hasOwn(FAMILY_OF, genre) ? FAMILY_OF[genre] : null) ?? null;

/** How dark a tone (0-1) makes a film's colours. */
export const depthOf = (tone: number): Depth => DEPTH_OF[axisLevel(tone)];

/** The mood tags of a film on the 0-1 scale, or null for a film with none. */
export const filmAxes = (film: Pick<FilmView, 'look'>): Axes | null => (film.look ? normalisePoint(film.look) : null);
