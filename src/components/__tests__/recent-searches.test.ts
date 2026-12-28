import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetSearches, recentSearches, rememberSearch } from '../recent-searches.ts';

describe('the recent searches of a browser', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the last five, the newest first, each once', () => {
    for (const q of ['dune', 'heat', 'alien', 'Dune', 'arrival', 'memento', 'sicario']) rememberSearch(q);
    expect(recentSearches()).toEqual(['sicario', 'memento', 'arrival', 'Dune', 'alien']);
    forgetSearches();
    expect(recentSearches()).toEqual([]);
  });

  it('holds a longer text of an earlier version as it is searched, once', () => {
    store.set('cinematch.recent-searches', JSON.stringify([`${'a'.repeat(100)}b`, 'dune', `${'a'.repeat(100)}c`]));
    expect(recentSearches()).toEqual(['a'.repeat(100), 'dune']);
  });

  it('is empty when the stored value is damaged or the storage is blocked', () => {
    store.set('cinematch.recent-searches', '{"a"');
    expect(recentSearches()).toEqual([]);
    vi.stubGlobal('localStorage', undefined);
    rememberSearch('dune');
    expect(recentSearches()).toEqual([]);
  });
});
