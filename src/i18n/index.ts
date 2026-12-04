import { AXES, type Axis } from '../engine/moods.ts';
import type { Axes } from '../engine/types.ts';
import { en } from './en.ts';

/** The UI dictionary. English is the only language for now; a second one would be chosen here. */
export const t = en;
export type { Dictionary } from './en.ts';

/** Joins words as "a, b and c". */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(t.reasons.list)}${t.reasons.and}${words.at(-1)}`;
}

/** The label of a genre bucket; unknown buckets keep their name, spaced. */
export const genreLabel = (bucket: string) => t.genres[bucket] ?? bucket.replace(/_/g, ' ');

/** An axis is worth naming when it sits at least this far from the middle. */
const AXIS_WORD_MIN = 0.2;

/** Which axes may be named and how many words at most; `only` leaves every other axis out. */
export interface AxisWordOptions {
  max?: number;
  only?: readonly Axis[];
}

/** Words for the most marked axes, strongest first: ["light tone", "slow pace"]. */
export function axisWordList(axes: Partial<Axes>, { max = 2, only = AXES }: AxisWordOptions = {}): string[] {
  return only
    .flatMap((a) => (axes[a] != null && Math.abs(axes[a] - 0.5) >= AXIS_WORD_MIN ? [{ a, d: axes[a] - 0.5 }] : []))
    .sort((x, y) => Math.abs(y.d) - Math.abs(x.d))
    .slice(0, max)
    .map(({ a, d }) => (d < 0 ? t.axes[a].low : t.axes[a].high));
}

/** The same words joined: "light tone and slow pace". */
export const axisWords = (axes: Partial<Axes>, options?: AxisWordOptions) => joinWords(axisWordList(axes, options));

const MINUTES_PER_DAY = 1440;

/** A watch time as "2 d 5 h" from a day upward, else "5 h 20 min". */
export function formatDuration(minutes: number): string {
  const days = Math.floor(minutes / MINUTES_PER_DAY);
  const hours = Math.floor((minutes % MINUTES_PER_DAY) / 60);
  const mins = minutes % 60;
  const parts = days > 0 ? [days && t.stats.days(days), hours && t.stats.hours(hours)] : [hours && t.stats.hours(hours), (mins || !hours) && t.stats.minutes(mins)];
  return parts.filter(Boolean).join(' ');
}
