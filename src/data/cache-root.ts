import { join } from 'node:path';

/**
 * Where network answers are cached. `CINEMATCH_CACHE_ROOT` names another folder (a build on a clean
 * copy of a cache). With recorded HTTP answers on (`CINEMATCH_HTTP_FIXTURES`, tests and the browser
 * specs), answers go to their own folder, so recorded answers never reach a real cache.
 */
export const FIXTURE_CACHE_ROOT = join('data', 'cache-fixtures');

export function cacheRoot(env: Record<string, string | undefined> = process.env): string {
  if (env.CINEMATCH_HTTP_FIXTURES) return FIXTURE_CACHE_ROOT;
  return env.CINEMATCH_CACHE_ROOT || join('data', 'cache');
}

export const cacheDir = (name: 'wikidata' | 'wikipedia' | 'wikipedia-plot' | 'wikipedia-views' | 'new-releases' | 'tmdb-images', env?: Record<string, string | undefined>) => join(/*turbopackIgnore: true*/ cacheRoot(env), name);
