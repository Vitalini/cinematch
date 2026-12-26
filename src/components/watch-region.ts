import { useSyncExternalStore } from 'react';
import { WATCH_REGIONS } from '../data/tmdb/watch.ts';
import { readKey, writeKey } from './visitor.ts';

const REGION_KEY = 'cinematch.watch-region';

/** The choice of this page when the browser refuses to store it (private mode). */
let unstored: string | null = null;

export function readWatchRegion(): string | null {
  const region = unstored ?? readKey(REGION_KEY);
  return region && WATCH_REGIONS.has(region) ? region : null;
}

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** The region this browser keeps, for every film of the page; null until a person chose one. It is never guessed. */
export const useWatchRegion = () => useSyncExternalStore(subscribe, readWatchRegion, () => null);

export function chooseWatchRegion(region: string): void {
  writeKey(REGION_KEY, region);
  unstored = readKey(REGION_KEY) === region ? null : region;
  listeners.forEach((listener) => listener());
}

const englishName = new Intl.DisplayNames(['en'], { type: 'region' });
export const regionName = (code: string): string => englishName.of(code) ?? code;

let sorted: ReadonlyArray<{ code: string; name: string }> | undefined;
/** Every region with its English name, in the order of the names. */
export const watchRegions = () => (sorted ??= [...WATCH_REGIONS].map((code) => ({ code, name: regionName(code) })).sort((a, b) => a.name.localeCompare(b.name, 'en')));
