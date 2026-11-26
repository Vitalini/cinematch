import { realSleep } from '../http-cache.ts';
import { defaultUserAgent } from './client.ts';

export const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
/** At most one search request per second per process, whatever the number of clients. */
export const SEARCH_INTERVAL_MS = 1000;

export interface SearchHit {
  id: string;
  label: string;
  description: string | null;
}

export interface WikidataSearch {
  /** Items whose English label or alias matches `query` (a Q-id finds that item), best first. */
  search(query: string, limit?: number): Promise<SearchHit[]>;
}

interface SearchResponse {
  error?: { code: string; info?: string };
  search?: Array<{ id: string; label?: string; description?: string }>;
}

const clock: { next: number } = ((globalThis as Record<symbol, { next: number }>)[Symbol.for('cinematch.wikidata-search')] ??= { next: 0 });

/** A live `wbsearchentities` client: no cache, the pipeline's User-Agent, one request per second. */
export function createWikidataSearch(opts: { fetch?: typeof fetch; userAgent?: string; sleep?: (ms: number) => Promise<void>; intervalMs?: number } = {}): WikidataSearch {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? realSleep;
  const interval = opts.intervalMs ?? SEARCH_INTERVAL_MS;
  const userAgent = opts.userAgent ?? defaultUserAgent();
  return {
    async search(query, limit = 10) {
      const wait = clock.next - Date.now();
      clock.next = Math.max(clock.next, Date.now()) + interval;
      if (wait > 0) await sleep(wait);
      const params = new URLSearchParams({ action: 'wbsearchentities', format: 'json', language: 'en', uselang: 'en', type: 'item', limit: String(limit), search: query });
      const res = await doFetch(`${WIKIDATA_API}?${params}`, { headers: { 'User-Agent': userAgent, Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`Wikidata search HTTP ${res.status}`);
      const body = (await res.json()) as SearchResponse;
      if (body.error) throw new Error(`Wikidata search error ${body.error.code}`);
      return (body.search ?? []).map((h) => ({ id: h.id, label: h.label ?? h.id, description: h.description ?? null }));
    },
  };
}
