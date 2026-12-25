import { jsonFileCache } from '../http-cache.ts';
import { createApiGet, getAll, titleResolver, type ApiOptions, type ApiPage, type ApiResponse, type ClientStats } from './client.ts';

export const VIEW_DAYS = 30;
const TOP_ENDPOINT = 'https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access';
const TITLES_PER_REQUEST = 50;

/** The views of one article; both are null when the article is missing or has no record. */
export interface ArticleViews {
  /** The sum over the 30 days that end the day before `today`, or over the ones that are present. */
  views: number | null;
  /** The last day the sum covers, `YYYY-MM-DD`. */
  day: string | null;
}

export interface ViewsClientOptions extends ApiOptions {
  cacheDir?: string | null;
}

export interface ViewsClient {
  /**
   * The English Wikipedia views of any number of titles, keyed by the requested title. The API only
   * knows the days before the real present day, so `today` (`YYYY-MM-DD`) in the past gives a sum
   * over fewer days.
   */
  views(titles: readonly string[], today: string): Promise<Map<string, ArticleViews>>;
  /**
   * The counts by day (`YYYY-MM-DD`) of the last `days` days before `today`, keyed by the requested
   * title, and nothing added up. A day without a count is left out. An answer without the record of a
   * title throws.
   */
  viewsByDay(titles: readonly string[], today: string, days: number): Promise<Map<string, Record<string, number>>>;
  /** The titles of the 1,000 most viewed articles of a month (`YYYY-MM`), the most viewed first. Not cached. */
  top(month: string): Promise<string[]>;
  readonly stats: ClientStats;
}

type TopAnswer = { items: Array<{ articles: Array<{ article: string }> }> };
type ViewsPage = ApiPage & { pageviews?: Record<string, number | null> };

function viewsParams(titles: string[], days = VIEW_DAYS): Record<string, string> {
  return {
    action: 'query',
    prop: 'pageviews',
    pvipdays: String(days),
    redirects: '1',
    maxlag: '5',
    format: 'json',
    formatversion: '2',
    titles: titles.join('|'),
  };
}

function dayBefore(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

type DayCounts = Array<[day: string, views: number]>;
const countedDays = (page: ViewsPage, endDay: string): DayCounts => Object.entries(page.pageviews ?? {}).filter((e): e is [string, number] => e[1] != null && e[0] <= endDay);

/**
 * The views of each title, or undefined for an existing page the API gave no answer for. A null
 * count is a day without views, or a day that is not counted yet: a day that is null for the whole
 * batch is not covered.
 */
function mapViews(titles: string[], responses: ApiResponse[], endDay: string): Array<ArticleViews | undefined> {
  const resolve = titleResolver(responses);
  const missing = new Set<string>();
  const counts = new Map<string, DayCounts>();
  let lastDay = '';
  for (const page of responses.flatMap((r) => (r.query?.pages ?? []) as ViewsPage[])) {
    if (page.missing || page.invalid) missing.add(page.title);
    else if (page.pageviews) {
      const counted = countedDays(page, endDay);
      counts.set(page.title, counted);
      for (const [day] of counted) if (day > lastDay) lastDay = day;
    }
  }
  return titles.map((title) => {
    const page = resolve(title);
    const counted = missing.has(page) ? [] : counts.get(page);
    if (!counted) return undefined;
    if (counted.length === 0) return { views: null, day: null };
    return { views: counted.reduce((sum, [, n]) => sum + n, 0), day: lastDay };
  });
}

/** The counts of each title by day, or undefined for an existing page the API gave no counts for. */
function mapDays(titles: string[], responses: ApiResponse[], endDay: string): Array<Record<string, number> | undefined> {
  const resolve = titleResolver(responses);
  const pages = new Map<string, ViewsPage>();
  for (const page of responses.flatMap((r) => (r.query?.pages ?? []) as ViewsPage[])) {
    // A continued answer repeats a page; keep the copy that carries the counts.
    if (page.pageviews || !pages.has(page.title)) pages.set(page.title, page);
  }
  return titles.map((title) => {
    const page = pages.get(resolve(title));
    if (!page) throw new Error(`Wikipedia gave no page record for the views of "${title}"`);
    return page.pageviews || page.missing || page.invalid ? Object.fromEntries(countedDays(page, endDay)) : undefined;
  });
}

/** A serial client for article views, cached per article and end day, so a batch may change between runs. */
export function createViewsClient(opts: ViewsClientOptions = {}): ViewsClient {
  const cache = jsonFileCache(opts.cacheDir ?? null);
  const stats: ClientStats = { requests: 0, cacheHits: 0, rateLimited: 0 };
  const get = createApiGet(opts, stats);

  /** One value per title, from the cache or in batches; a title without an answer gets `none` and is not cached. */
  async function perTitle<T>(
    titles: readonly string[],
    keyOf: (title: string) => object,
    days: number,
    read: (batch: string[], responses: ApiResponse[]) => Array<T | undefined>,
    none: () => T,
  ): Promise<Map<string, T>> {
    const key = (title: string) => JSON.stringify(keyOf(title));
    const found = new Map<string, T>();
    const wanted: string[] = [];
    for (const title of new Set(titles)) {
      const hit = cache.get<T>(key(title));
      if (hit) {
        stats.cacheHits++;
        found.set(title, hit);
      } else wanted.push(title);
    }
    for (let i = 0; i < wanted.length; i += TITLES_PER_REQUEST) {
      const batch = wanted.slice(i, i + TITLES_PER_REQUEST);
      const answers = read(batch, await getAll(get, viewsParams(batch, days)));
      batch.forEach((title, j) => {
        const answer = answers[j];
        if (answer) cache.set(key(title), answer);
        found.set(title, answer ?? none());
      });
    }
    return found;
  }

  return {
    stats,
    async views(titles, today) {
      const endDay = dayBefore(today);
      return perTitle(titles, (title) => ({ title, endDay }), VIEW_DAYS, (batch, responses) => mapViews(batch, responses, endDay), () => ({ views: null, day: null }));
    },
    async viewsByDay(titles, today, days) {
      const endDay = dayBefore(today);
      return perTitle(titles, (title) => ({ title, endDay, days }), days, (batch, responses) => mapDays(batch, responses, endDay), () => ({}));
    },
    async top(month) {
      const getTop = createApiGet({ ...opts, endpoint: `${TOP_ENDPOINT}/${month.replace('-', '/')}/all-days` }, stats);
      const answer = (await getTop({})) as unknown as TopAnswer;
      return answer.items[0]!.articles.map((a) => a.article.replaceAll('_', ' '));
    },
  };
}
