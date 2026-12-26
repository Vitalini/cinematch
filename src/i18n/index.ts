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

/** "France, Belgium or Canada". */
export const eitherOf = (words: readonly string[]) => new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(words);

/** The label of a genre bucket; unknown buckets keep their name, spaced. */
export const genreLabel = (bucket: string) => t.genres[bucket] ?? bucket.replace(/_/g, ' ');

export type AxisLevel = 'low' | 'mid' | 'high';

/** The level an axis value of 0-1 is named by: under 0.4 low, from 0.4 to 0.6 middle, over 0.6 high. */
export function axisLevel(value: number): AxisLevel {
  // An average can miss a limit by a rounding error; it still belongs to the middle.
  const v = Math.round(value * 1e6) / 1e6;
  return v < 0.4 ? 'low' : v > 0.6 ? 'high' : 'mid';
}

/** The place of an axis value of 0-1 on a scale of five steps, from 1 to 5. */
export const axisStep = (value: number) => Math.round(value * 4) + 1;

/** The word of an axis value: "light", "some tension". */
export const axisWord = (axis: Axis, value: number) => t.axes[axis][axisLevel(value)];

/** The word as it stands in a sentence: "light tone", "some tension". */
export const axisPhrase = (axis: Axis, level: AxisLevel) => t.axisPhrase[axis](t.axes[axis][level]);

/** Phrases for the axes outside the middle, the most marked first, joined: "light tone and slow pace". */
export const axisWords = (axes: Partial<Axes>) =>
  joinWords(
    AXES.flatMap((a) => (axes[a] != null && axisLevel(axes[a]) !== 'mid' ? [{ a, v: axes[a] }] : []))
      .sort((x, y) => Math.abs(y.v - 0.5) - Math.abs(x.v - 0.5))
      .map(({ a, v }) => axisPhrase(a, axisLevel(v))),
  );

/** Starts a sentence with a capital. */
export const capitalised = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const MINUTES_PER_DAY = 1440;

/** A watch time as "2 d 5 h" from a day upward, else "5 h 20 min". */
export function formatDuration(minutes: number): string {
  const days = Math.floor(minutes / MINUTES_PER_DAY);
  const hours = Math.floor((minutes % MINUTES_PER_DAY) / 60);
  const mins = minutes % 60;
  const parts = days > 0 ? [days && t.stats.days(days), hours && t.stats.hours(hours)] : [hours && t.stats.hours(hours), (mins || !hours) && t.stats.minutes(mins)];
  return parts.filter(Boolean).join(' ');
}
