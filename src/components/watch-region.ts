import { useSyncExternalStore } from 'react';
import { WATCH_REGIONS } from '../data/tmdb/watch.ts';
import { readKey, writeKey } from './visitor.ts';
import { regionOfZone } from './zone-regions.ts';

const REGION_KEY = 'cinematch.watch-region';

/** The choice of this page when the browser refuses to store it (private mode). */
let unstored: string | null = null;

/** The region a person chose in this browser. */
export function readWatchRegion(): string | null {
  const region = unstored ?? readKey(REGION_KEY);
  return region && WATCH_REGIONS.has(region) ? region : null;
}

function regionOfLanguage(tag: string): string | undefined {
  try {
    return new Intl.Locale(tag).region;
  } catch {
    return undefined;
  }
}

/**
 * The region the settings of the browser name: the first of its languages that has one ("en-CA"),
 * else the country of its time zone. A language alone names no country. Nothing is asked or stored.
 */
export function browserRegion(): string | null {
  const named = [...navigator.languages.map(regionOfLanguage), regionOfZone(Intl.DateTimeFormat().resolvedOptions().timeZone)];
  return named.find((region) => region && WATCH_REGIONS.has(region)) ?? null;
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

/** The region for every film of the page: the chosen one, else the one of the browser. Null on the server, and when the browser names none. */
export function useWatchRegion() {
  const chosen = useSyncExternalStore(subscribe, readWatchRegion, () => null);
  const region = useSyncExternalStore(subscribe, () => readWatchRegion() ?? browserRegion(), () => null);
  return { region, chosen: chosen !== null };
}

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
