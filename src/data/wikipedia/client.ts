import { jsonFileCache, realSleep } from '../http-cache.ts';
import { defaultUserAgent, RateLimitError, retryAfterMs } from '../wikidata/client.ts';

export const WP_ENDPOINT = 'https://en.wikipedia.org/w/api.php';
/** TextExtracts returns at most 20 intro extracts per request. */
export const TITLES_PER_REQUEST = 20;

/** The lead of one requested title, after normalisation and redirects. */
export interface Lead {
  /** The title as requested (the film's enwiki sitelink). */
  title: string;
  extract: string | null;
  revid: number | null;
}

export interface WikipediaClientOptions {
  endpoint?: string;
  userAgent?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  cacheDir?: string | null;
  maxRetries?: number;
  timeoutMs?: number;
}

export interface WikipediaClient {
  leads(titles: string[]): Promise<Lead[]>;
  readonly stats: { requests: number; cacheHits: number; rateLimited: number };
}

interface ApiPage {
  title: string;
  extract?: string;
  lastrevid?: number;
  missing?: boolean;
  invalid?: boolean;
}
interface ApiResponse {
  error?: { code: string; info?: string };
  continue?: Record<string, string>;
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    redirects?: Array<{ from: string; to: string }>;
    pages?: ApiPage[];
  };
}

export function leadParams(titles: string[]): Record<string, string> {
  return {
    action: 'query',
    prop: 'extracts|info',
    exintro: '1',
    explaintext: '1',
    exlimit: String(TITLES_PER_REQUEST),
    redirects: '1',
    maxlag: '5',
    format: 'json',
    formatversion: '2',
    titles: titles.join('|'),
  };
}

/** Maps every requested title to its page through the `normalized` and `redirects` lists. */
export function mapLeads(titles: string[], responses: ApiResponse[]): Lead[] {
  const step = new Map<string, string>();
  const pages = new Map<string, ApiPage>();
  for (const r of responses) {
    for (const n of [...(r.query?.normalized ?? []), ...(r.query?.redirects ?? [])]) step.set(n.from, n.to);
    for (const p of r.query?.pages ?? []) {
      const prev = pages.get(p.title);
      // A continued response repeats a page; keep the copy that carries the extract.
      if (!prev || (p.extract && !prev.extract)) pages.set(p.title, { ...prev, ...p });
    }
  }
  return titles.map((title) => {
    let t = title;
    for (let hops = 0; step.has(t) && hops < 4; hops++) t = step.get(t)!;
    const page = pages.get(t);
    const ok = page && !page.missing && !page.invalid;
    return { title, extract: ok && page.extract ? page.extract : null, revid: ok ? (page.lastrevid ?? null) : null };
  });
}

/**
 * A serial client for English Wikipedia leads: one request at a time, the project User-Agent,
 * `maxlag=5` with a wait on lag errors, Retry-After on 429 and a stop after 3 in a row.
 */
export function createWikipediaClient(opts: WikipediaClientOptions = {}): WikipediaClient {
  const endpoint = opts.endpoint ?? WP_ENDPOINT;
  const userAgent = opts.userAgent ?? defaultUserAgent();
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? realSleep;
  const maxRetries = opts.maxRetries ?? 5;
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const cache = jsonFileCache(opts.cacheDir ?? null);
  const stats = { requests: 0, cacheHits: 0, rateLimited: 0 };
  let consecutive429 = 0;

  async function get(params: Record<string, string>): Promise<ApiResponse> {
    let failures = 0;
    for (;;) {
      stats.requests++;
      let res: Response;
      try {
        res = await doFetch(`${endpoint}?${new URLSearchParams(params)}`, {
          headers: { 'User-Agent': userAgent, Accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        if (++failures > maxRetries) throw err;
        await sleep(2 ** failures * 1000);
        continue;
      }
      if (res.status === 429) {
        stats.rateLimited++;
        if (++consecutive429 >= 3) throw new RateLimitError('Wikipedia returned 429 three times in a row; stopping');
        await sleep(retryAfterMs(res.headers.get('retry-after')) ?? 60_000);
        continue;
      }
      consecutive429 = 0;
      if (res.status >= 500) {
        if (++failures > maxRetries) throw new Error(`Wikipedia HTTP ${res.status}`);
        await sleep(2 ** failures * 1000);
        continue;
      }
      if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
      const body = (await res.json()) as ApiResponse;
      if (body.error?.code === 'maxlag') {
        if (++failures > maxRetries) throw new Error('Wikipedia replication lag stayed above maxlag');
        await sleep(retryAfterMs(res.headers.get('retry-after')) ?? 5_000);
        continue;
      }
      if (body.error) throw new Error(`Wikipedia API error ${body.error.code}: ${body.error.info ?? ''}`);
      return body;
    }
  }

  return {
    stats,
    async leads(titles) {
      if (titles.length > TITLES_PER_REQUEST) throw new Error(`At most ${TITLES_PER_REQUEST} titles per request`);
      const base = leadParams(titles);
      const key = JSON.stringify(base);
      const hit = cache.get<ApiResponse[]>(key);
      if (hit) {
        stats.cacheHits++;
        return mapLeads(titles, hit);
      }
      const responses: ApiResponse[] = [];
      let cont: Record<string, string> | undefined = {};
      while (cont) {
        const r = await get({ ...base, ...cont });
        responses.push(r);
        cont = r.continue;
      }
      cache.set(key, responses);
      return mapLeads(titles, responses);
    },
  };
}
