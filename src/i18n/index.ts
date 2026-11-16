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
