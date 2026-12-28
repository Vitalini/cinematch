/** The last searches of this browser, for the start of Search. They never leave it. */
import { cleanQuery } from '../server/text-limits.ts';
import { pageHasEnded } from './fresh-page.ts';
import { readKey, removeKey, writeKey } from './visitor.ts';

const KEY = 'cinematch.recent-searches';
const MAX_RECENT = 5;

/** Newest first, a longer text that an earlier version kept as it is searched now; empty when nothing is stored or the storage is blocked. */
export function recentSearches(): string[] {
  try {
    const stored: unknown = JSON.parse(readKey(KEY) ?? '[]');
    return Array.isArray(stored) ? [...new Set(stored.filter((x) => typeof x === 'string').map(cleanQuery))].slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/** Puts `query` first; the same words in another case take its place. A page about to load again for another year or profile adds nothing. */
export function rememberSearch(query: string): void {
  if (pageHasEnded()) return;
  const same = query.toLowerCase();
  writeKey(KEY, JSON.stringify([query, ...recentSearches().filter((q) => q.toLowerCase() !== same)].slice(0, MAX_RECENT)));
}

export const forgetSearches = (): void => removeKey(KEY);
