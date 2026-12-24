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

/** How requests are sent, for every client of the English Wikipedia API. */
export interface ApiOptions {
  endpoint?: string;
  userAgent?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
  timeoutMs?: number;
}

export interface WikipediaClientOptions extends ApiOptions {
  cacheDir?: string | null;
  /** Folder for plot sections; defaults to `<cacheDir>-plot`. */
  plotCacheDir?: string | null;
}

export interface ClientStats {
  requests: number;
  cacheHits: number;
  rateLimited: number;
}

/** The plot section of one requested title; `plot` is null when the article has no such section. */
export interface Plot {
  title: string;
  plot: string | null;
  revid: number | null;
}

/** The first section of one article, after redirects. */
export interface FirstSection {
  /** The title of the article, not the requested one. */
  title: string;
  qid: string | null;
  revid: number;
  wikitext: string;
}

export interface WikipediaClient {
  leads(titles: string[]): Promise<Lead[]>;
  /**
   * The plot section of one article: one page per request, since TextExtracts returns a full
   * extract for one page only. Only the section is cached, not the article. With `cacheOnly`
   * a title that is not cached gives undefined and no request is made.
   */
  plot(title: string, opts?: { cacheOnly?: boolean }): Promise<Plot | undefined>;
  /** The Wikidata item of an article, following redirects; null when the page or its item is missing. Not cached. */
  wikibaseItem(title: string): Promise<string | null>;
  /** The articles in a category (its name without the prefix), without those of its subcategories. `day` is a part of the cache key. */
  categoryMembers(category: string, day: string): Promise<string[]>;
  /** The first section of each article; a title without a page is left out, and two titles of one article give it once. */
  firstSections(titles: readonly string[], day: string): Promise<FirstSection[]>;
  /** The names of the visible categories of each article, without the prefix, by requested title. */
  categoriesOf(titles: readonly string[], day: string): Promise<Map<string, string[]>>;
  readonly stats: ClientStats;
}

export interface ApiPage {
  title: string;
  extract?: string;
  lastrevid?: number;
  missing?: boolean;
  invalid?: boolean;
}
export interface ApiResponse {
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

export function plotParams(title: string): Record<string, string> {
  return {
    action: 'query',
    prop: 'extracts|info',
    explaintext: '1',
    exsectionformat: 'wiki',
    redirects: '1',
    maxlag: '5',
    format: 'json',
    formatversion: '2',
    titles: title,
  };
}

/** Section titles that hold what a film is about, in English Wikipedia film articles. */
export const PLOT_HEADINGS = ['plot', 'plot summary', 'synopsis', 'premise', 'summary', 'story', 'storyline'];

/**
 * The first top-level section of a plain-text extract (wiki heading format) whose heading is a
 * plot heading, without its sub-headings. Null when there is none or it is empty.
 */
export function plotSection(extract: string): string | null {
  const lines = extract.split('\n');
  const top = (l: string) => /^==[^=].*[^=]==\s*$/.test(l.trim());
  const start = lines.findIndex((l) => top(l) && PLOT_HEADINGS.includes(l.trim().replace(/^=+|=+$/g, '').trim().toLowerCase()));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && top(l));
  const body = lines
    .slice(start + 1, end < 0 ? undefined : end)
    .filter((l) => !/^=+.*=+\s*$/.test(l.trim()))
    .join('\n')
    .trim();
  return body === '' ? null : body;
}

/** The page title a requested title leads to, through the `normalized` and `redirects` lists. */
export function titleResolver(responses: ApiResponse[]): (title: string) => string {
  const step = new Map<string, string>();
  for (const r of responses) {
    for (const n of [...(r.query?.normalized ?? []), ...(r.query?.redirects ?? [])]) step.set(n.from, n.to);
  }
  return (title) => {
    let t = title;
    for (let hops = 0; step.has(t) && hops < 4; hops++) t = step.get(t)!;
    return t;
  };
}

type ContentPage = ApiPage & {
  pageprops?: { wikibase_item?: string };
  revisions?: Array<{ revid: number; slots: { main: { content?: string } } }>;
  categories?: Array<{ title: string }>;
};

/** Titles per request where the API gives no extracts. */
const CONTENT_TITLES = 50;
const withoutPrefix = (category: string) => category.replace(/^Category:/, '');

/**
 * The pages of one batch by requested title, with the parts of every continuation together. A
 * requested title without a page record makes the answer incomplete, and so a failed request.
 */
function contentPages(titles: readonly string[], responses: ApiResponse[]): Map<string, ContentPage> {
  const pages = new Map<string, ContentPage>();
  for (const page of responses.flatMap((r) => (r.query?.pages ?? []) as ContentPage[])) {
    const before = pages.get(page.title);
    pages.set(page.title, { ...before, ...page, categories: [...(before?.categories ?? []), ...(page.categories ?? [])] });
  }
  const resolve = titleResolver(responses);
  return new Map(
    titles.map((title) => {
      const page = pages.get(resolve(title));
      if (!page) throw new Error(`Wikipedia gave no page record for "${title}"`);
      return [title, page];
    }),
  );
}

/** The lead of every requested title, in the order of the request. */
export function mapLeads(titles: string[], responses: ApiResponse[]): Lead[] {
  const resolve = titleResolver(responses);
  const pages = new Map<string, ApiPage>();
  for (const r of responses) {
    for (const p of r.query?.pages ?? []) {
      const prev = pages.get(p.title);
      // A continued response repeats a page; keep the copy that carries the extract.
      if (!prev || (p.extract && !prev.extract)) pages.set(p.title, { ...prev, ...p });
    }
  }
  return titles.map((title) => {
    const page = pages.get(resolve(title));
    const ok = page && !page.missing && !page.invalid;
    return { title, extract: ok && page.extract ? page.extract : null, revid: ok ? (page.lastrevid ?? null) : null };
  });
}

/**
 * One API request with the project User-Agent, a wait on lag errors, Retry-After on 429 and a stop
 * after 3 in a row. Callers send `maxlag=5` and await each request before the next.
 */
export function createApiGet(opts: ApiOptions, stats: ClientStats): (params: Record<string, string>) => Promise<ApiResponse> {
  const endpoint = opts.endpoint ?? WP_ENDPOINT;
  const userAgent = opts.userAgent ?? defaultUserAgent();
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? realSleep;
  const maxRetries = opts.maxRetries ?? 5;
  const timeoutMs = opts.timeoutMs ?? 30_000;
  let consecutive429 = 0;

  return async function get(params) {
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
  };
}

/** Every answer of one query, following `continue` to its end. */
export async function getAll(get: (params: Record<string, string>) => Promise<ApiResponse>, params: Record<string, string>): Promise<ApiResponse[]> {
  const responses: ApiResponse[] = [];
  let cont: Record<string, string> | undefined = {};
  while (cont) {
    const r = await get({ ...params, ...cont });
    responses.push(r);
    cont = r.continue;
  }
  return responses;
}

/** A serial client for English Wikipedia leads, plot sections and items: one request at a time. */
export function createWikipediaClient(opts: WikipediaClientOptions = {}): WikipediaClient {
  const cache = jsonFileCache(opts.cacheDir ?? null);
  const plotCache = jsonFileCache(opts.plotCacheDir ?? (opts.cacheDir ? `${opts.cacheDir}-plot` : null));
  const stats: ClientStats = { requests: 0, cacheHits: 0, rateLimited: 0 };
  const get = createApiGet(opts, stats);

  /** One query with all its continuations, cached by `day` as the value that `read` makes of it. */
  async function daily<T>(day: string, query: Record<string, string>, read: (responses: ApiResponse[]) => T): Promise<T> {
    const params = { action: 'query', maxlag: '5', format: 'json', formatversion: '2', ...query };
    const key = JSON.stringify({ day, ...params });
    const hit = cache.get<T>(key);
    if (hit) {
      stats.cacheHits++;
      return hit;
    }
    const value = read(await getAll(get, params));
    cache.set(key, value);
    return value;
  }

  /** `daily` for any number of titles, a batch per query. */
  async function inBatches<T>(titles: readonly string[], day: string, query: Record<string, string>, read: (pages: Map<string, ContentPage>) => T[]): Promise<T[]> {
    const wanted = [...new Set(titles)];
    const out: T[] = [];
    for (let i = 0; i < wanted.length; i += CONTENT_TITLES) {
      const batch = wanted.slice(i, i + CONTENT_TITLES);
      out.push(...(await daily(day, { ...query, redirects: '1', titles: batch.join('|') }, (responses) => read(contentPages(batch, responses)))));
    }
    return out;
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
      const responses = await getAll(get, base);
      cache.set(key, responses);
      return mapLeads(titles, responses);
    },
    async plot(title, opts = {}) {
      const params = plotParams(title);
      const key = JSON.stringify(params);
      const hit = plotCache.get<Plot>(key);
      if (hit) {
        stats.cacheHits++;
        return hit;
      }
      if (opts.cacheOnly) return undefined;
      const r = await get(params);
      const [lead] = mapLeads([title], [r]);
      const plot: Plot = { title, plot: lead?.extract ? plotSection(lead.extract) : null, revid: lead?.revid ?? null };
      plotCache.set(key, plot);
      return plot;
    },
    async wikibaseItem(title) {
      const r = (await get({ action: 'query', format: 'json', formatversion: '2', prop: 'pageprops', ppprop: 'wikibase_item', redirects: '1', titles: title })) as ApiResponse & {
        query?: { pages?: Array<ApiPage & { pageprops?: { wikibase_item?: string } }> };
      };
      return r.query?.pages?.[0]?.pageprops?.wikibase_item ?? null;
    },
    categoryMembers(category, day) {
      const query = { list: 'categorymembers', cmtitle: `Category:${category}`, cmnamespace: '0', cmtype: 'page', cmprop: 'title', cmlimit: '500' };
      return daily(day, query, (responses) =>
        responses.flatMap((r) => {
          const members = (r.query as { categorymembers?: Array<{ title: string }> } | undefined)?.categorymembers;
          if (!members) throw new Error(`Wikipedia gave no list of the members of "${category}"`);
          return members.map((m) => m.title);
        }),
      );
    },
    async firstSections(titles, day) {
      const query = { prop: 'revisions|pageprops', ppprop: 'wikibase_item', rvprop: 'ids|content', rvslots: 'main', rvsection: '0' };
      const found = await inBatches(titles, day, query, (pages) =>
        [...pages].flatMap(([requested, page]): FirstSection[] => {
          if (page.missing || page.invalid) return [];
          const revision = page.revisions?.[0];
          if (revision?.slots.main.content === undefined) throw new Error(`Wikipedia gave no text for "${requested}"`);
          return [{ title: page.title, qid: page.pageprops?.wikibase_item ?? null, revid: revision.revid, wikitext: revision.slots.main.content }];
        }),
      );
      return [...new Map(found.map((s) => [s.title, s])).values()];
    },
    async categoriesOf(titles, day) {
      const query = { prop: 'categories', clshow: '!hidden', cllimit: '500' };
      return new Map(await inBatches(titles, day, query, (pages) => [...pages].map(([title, page]): [string, string[]] => [title, (page.categories ?? []).map((c) => withoutPrefix(c.title))])));
    },
  };
}
