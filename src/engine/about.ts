import type { EraId, Intensity, WatchWith } from './types.ts';

/**
 * The "About you" answers as the engine reads them. Pure and free of server code, so the client
 * shares the lists.
 */

export const WATCH_WITH: readonly WatchWith[] = ['alone', 'partner', 'kids', 'friends'];
export const ERA_IDS: readonly EraId[] = ['classics', '1970s_80s', '1990s_2000s', '2010s_now'];
export const INTENSITIES: readonly Intensity[] = ['gentle', 'some_tension', 'anything'];

/** The release years of each era, both ends included; null means open. */
export const ERA_YEARS: Readonly<Record<EraId, { from: number | null; to: number | null }>> = {
  classics: { from: null, to: 1969 },
  '1970s_80s': { from: 1970, to: 1989 },
  '1990s_2000s': { from: 1990, to: 2009 },
  '2010s_now': { from: 2010, to: null },
};

/** The era of a release year, or null for an unknown year. */
export function eraOf(year: number | null): EraId | null {
  if (year == null) return null;
  return ERA_IDS.find((id) => (ERA_YEARS[id].from ?? -Infinity) <= year && year <= (ERA_YEARS[id].to ?? Infinity)) ?? null;
}
