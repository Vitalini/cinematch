import { join } from 'node:path';
import { cacheRoot } from '../../data/cache-root.ts';
import { fixtureFetchFromEnv } from '../../data/fixture-fetch.ts';
import { createTmdbClient, type TmdbClient } from '../../data/tmdb/client.ts';
import { TMDB_LOGO } from '../../data/tmdb/enrich.ts';
import { createWikidataClient, type WikidataClient } from '../../data/wikidata/client.ts';
import { createWikidataSearch, type WikidataSearch } from '../../data/wikidata/search.ts';
import { createWikipediaClient, type WikipediaClient } from '../../data/wikipedia/client.ts';
import { createViewsClient, type ViewsClient } from '../../data/wikipedia/views.ts';

/**
 * Where the admin's network clients cache and how they fetch. `CINEMATCH_HTTP_FIXTURES` swaps the
 * network for recorded answers and the cache for its own folder; tests point both elsewhere.
 */
export const jobDeps: { cacheRoot: string; tmdbLogo: string; fetch?: typeof fetch } = { cacheRoot: cacheRoot(), tmdbLogo: TMDB_LOGO, fetch: fixtureFetchFromEnv() };

const withFetch = () => (jobDeps.fetch ? { fetch: jobDeps.fetch } : {});

/** A WDQS client caching under `cacheDir`; null turns the cache off. */
export const wikidata = (cacheDir: string | null): WikidataClient => createWikidataClient({ cacheDir, ...withFetch() });
/** The regular Wikidata cache, for answers that rarely change (genre closures). */
export const cachedWikidata = (): WikidataClient => wikidata(join(jobDeps.cacheRoot, 'wikidata'));
export const wikipedia = (): WikipediaClient =>
  createWikipediaClient({ cacheDir: join(jobDeps.cacheRoot, 'wikipedia'), plotCacheDir: join(jobDeps.cacheRoot, 'wikipedia-plot'), ...withFetch() });
export const articleViews = (): ViewsClient => createViewsClient({ cacheDir: join(jobDeps.cacheRoot, 'wikipedia-views'), ...withFetch() });
export const tmdb = (token: string): TmdbClient => createTmdbClient({ token, ...withFetch() });
export const wikidataSearch = (): WikidataSearch => createWikidataSearch(withFetch());
