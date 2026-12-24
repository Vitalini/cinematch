/** The last searches of this browser, for the start of Search. They never leave it. */
import { readKey, removeKey, writeKey } from './visitor.ts';

const KEY = 'cinematch.recent-searches';
const MAX_RECENT = 5;

/** Newest first; empty when nothing is stored or the storage is blocked. */
export function recentSearches(): string[] {
  try {
    const stored: unknown = JSON.parse(readKey(KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((x) => typeof x === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/** Puts `query` first; the same words in another case take its place. */
export function rememberSearch(query: string): void {
  const same = query.toLowerCase();
  writeKey(KEY, JSON.stringify([query, ...recentSearches().filter((q) => q.toLowerCase() !== same)].slice(0, MAX_RECENT)));
}

export const forgetSearches = (): void => removeKey(KEY);
