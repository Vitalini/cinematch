import { AXES, normalisePoint } from '../engine/moods.ts';
import type { Axes } from '../engine/types.ts';
import { axisLevel, axisWord, capitalised, type AxisLevel } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { shownGenre } from './film-label.ts';

type Family = 'warm' | 'rose' | 'blue' | 'violet' | 'green';
type Depth = 'light' | 'mid' | 'deep';

/** The colour family of each genre bucket; a bucket not listed here (sport) is neutral. */
const FAMILY_OF: Partial<Record<string, Family>> = {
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

export type TitleBlock = 'neutral' | `${Family}-${Depth}`;

/** The colour block behind a title: the genre picks the family, the tone (0-1) the depth. */
export function titleBlock(genre: string | null | undefined, tone: number | null | undefined): TitleBlock {
  const family = genre ? FAMILY_OF[genre] : undefined;
  return family && tone != null ? `${family}-${DEPTH_OF[axisLevel(tone)]}` : 'neutral';
}

/** The mood tags of a film on the 0-1 scale, or null for a film with none. */
export const filmAxes = (film: Pick<FilmView, 'look'>): Axes | null => (film.look ? normalisePoint(film.look) : null);

/** The class of a film's title block. */
export const titleBlockClass = (film: Pick<FilmView, 'look' | 'genres' | 'primaryGenre'>) => `block-${titleBlock(shownGenre(film), filmAxes(film)?.tone)}`;

/** Tone, pace, intensity and story in words: "Light · Slow · Gentle · Easy to follow". */
export const feelLine = (axes: Axes) => AXES.map((a) => capitalised(axisWord(a, axes[a]))).join(' · ');
