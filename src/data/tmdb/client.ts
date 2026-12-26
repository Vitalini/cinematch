import { realSleep } from '../http-cache.ts';
import { RateLimitError, retryAfterMs } from '../wikidata/client.ts';
import { parseWatch, type WatchByRegion } from './watch.ts';

export const TMDB_API = 'https://api.themoviedb.org/3';
/** TMDB allows about 40 requests per second; the client stays at half of that. */
export const TMDB_REQUESTS_PER_SECOND = 20;

/** The display fields of one TMDB movie. */
export interface TmdbMovie {
  posterPath: string | null;
  backdropPath: string | null;
  voteAverage: number | null;
  voteCount: number | null;
  /** The services by region, or null when the answer does not hold that part. */
  watch: WatchByRegion | null;
}

export interface TmdbClientOptions {
  /** A TMDB API Read Access Token, sent as a bearer token. */
  token: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  requestsPerSecond?: number;
  /** Retries for network and server errors other than 429. */
  maxRetries?: number;
  timeoutMs?: number;
}

export interface TmdbClient {
  /** The movie's display fields, or null when TMDB does not know the id. */
  movie(tmdbId: number): Promise<TmdbMovie | null>;
  readonly stats: { requests: number; rateLimited: number };
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** An image path as TMDB sends it, or null for anything else: no host, folder or SVG gets into an image address. */
export const tmdbImagePath = (v: unknown): string | null => (typeof v === 'string' && /^\/[A-Za-z0-9_-]+\.(jpg|png)$/.test(v) ? v : null);

/**
 * A serial TMDB client: at most `requestsPerSecond` request starts per second, Retry-After on
 * 429, and a hard stop after 3 consecutive 429 responses.
 */
export function createTmdbClient(opts: TmdbClientOptions): TmdbClient {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? realSleep;
  const now = opts.now ?? Date.now;
  const interval = 1000 / (opts.requestsPerSecond ?? TMDB_REQUESTS_PER_SECOND);
  const maxRetries = opts.maxRetries ?? 3;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const stats = { requests: 0, rateLimited: 0 };
  let nextStart = 0;
  let consecutive429 = 0;
  let queue: Promise<unknown> = Promise.resolve();

  async function send(tmdbId: number): Promise<TmdbMovie | null> {
    let failures = 0;
    for (;;) {
      const wait = nextStart - now();
      if (wait > 0) await sleep(wait);
      nextStart = Math.max(now(), nextStart) + interval;
      stats.requests++;
      let res: Response;
      try {
        res = await doFetch(`${TMDB_API}/movie/${tmdbId}?append_to_response=watch/providers`, {
          headers: { Authorization: `Bearer ${opts.token}`, Accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        if (++failures > maxRetries) throw err;
        await sleep(2 ** failures * 1000);
        continue;
      }

      if (res.status === 429) {
        stats.rateLimited++;
        if (++consecutive429 >= 3) throw new RateLimitError('TMDB returned 429 three times in a row; stopping');
        await sleep(retryAfterMs(res.headers.get('retry-after')) ?? 10_000);
        continue;
      }
      consecutive429 = 0;

      if (res.status === 404) return null;
      if (res.ok) {
        const body = (await res.json()) as Record<string, unknown>;
        return {
          posterPath: tmdbImagePath(body.poster_path),
          backdropPath: tmdbImagePath(body.backdrop_path),
          voteAverage: num(body.vote_average),
          voteCount: num(body.vote_count),
          watch: parseWatch(body['watch/providers']),
        };
      }
      if (res.status < 500 || ++failures > maxRetries) throw new Error(`TMDB HTTP ${res.status} for movie ${tmdbId}`);
      await sleep(2 ** failures * 1000);
    }
  }

  return {
    stats,
    movie(tmdbId) {
      const next = queue.then(() => send(tmdbId));
      queue = next.catch(() => undefined);
      return next;
    },
  };
}

/** TMDB terms: no TMDB data is cached longer than six months. Older rows are never shown. */
export const TMDB_MAX_AGE_DAYS = 180;
/** Enrichment refreshes rows older than this, well inside the six-month limit. */
export const TMDB_REFRESH_DAYS = 150;
