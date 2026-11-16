import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const WDQS_ENDPOINT = 'https://query.wikidata.org/sparql';
const ENTITY_PREFIX = 'http://www.wikidata.org/entity/';

/** One SPARQL result row. Entity URIs are shortened to their QID. */
export type Row = Record<string, string>;

export class RateLimitError extends Error {}
/** The query hit the server deadline; a smaller query may succeed. */
export class QueryTimeoutError extends Error {}

export interface WikidataClientOptions {
  endpoint?: string;
  userAgent?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Folder for cached responses, keyed by query hash. Null disables the cache. */
  cacheDir?: string | null;
  /** Retries for server errors other than 429. */
  maxRetries?: number;
  timeoutMs?: number;
}

export interface WikidataClient {
  query(sparql: string): Promise<Row[]>;
  readonly stats: { requests: number; cacheHits: number; rateLimited: number };
}

/** `CineMatch/<version> (<repository URL>) node/<version>`, per the Wikimedia User-Agent policy. */
export function defaultUserAgent(): string {
  const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, '..', '..', '..', 'package.json'), 'utf8')) as {
    version: string;
    repository: { url: string };
  };
  return `CineMatch/${pkg.version} (${pkg.repository.url}) node/${process.versions.node}`;
}

/** Wait in milliseconds from a Retry-After header (delta seconds or an HTTP date), else null. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const secs = Number(header);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export function parseBindings(json: unknown): Row[] {
  const bindings = (json as { results?: { bindings?: Array<Record<string, { value: string }>> } }).results?.bindings;
  if (!Array.isArray(bindings)) throw new Error('WDQS response has no results.bindings');
  return bindings.map((b) => {
    const row: Row = {};
    for (const [k, v] of Object.entries(b)) {
      row[k] = v.value.startsWith(ENTITY_PREFIX) ? v.value.slice(ENTITY_PREFIX.length) : v.value;
    }
    return row;
  });
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * A serial WDQS client: one request in flight, a descriptive User-Agent, Retry-After on 429,
 * and a hard stop after 3 consecutive 429 responses.
 */
export function createWikidataClient(opts: WikidataClientOptions = {}): WikidataClient {
  const endpoint = opts.endpoint ?? WDQS_ENDPOINT;
  const userAgent = opts.userAgent ?? defaultUserAgent();
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? realSleep;
  const maxRetries = opts.maxRetries ?? 3;
  const timeoutMs = opts.timeoutMs ?? 75_000;
  const cacheDir = opts.cacheDir ?? null;
  if (cacheDir) mkdirSync(cacheDir, { recursive: true });

  const stats = { requests: 0, cacheHits: 0, rateLimited: 0 };
  let consecutive429 = 0;
  let queue: Promise<unknown> = Promise.resolve();

  async function send(sparql: string): Promise<Row[]> {
    let failures = 0;
    for (;;) {
      stats.requests++;
      let res: Response;
      try {
        res = await doFetch(endpoint, {
          method: 'POST',
          headers: {
            'User-Agent': userAgent,
            Accept: 'application/sparql-results+json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({ query: sparql }).toString(),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'TimeoutError') throw new QueryTimeoutError('WDQS request timed out');
        if (++failures > maxRetries) throw err;
        await sleep(2 ** failures * 1000);
        continue;
      }

      if (res.status === 429) {
        stats.rateLimited++;
        if (++consecutive429 >= 3) throw new RateLimitError('WDQS returned 429 three times in a row; stopping');
        await sleep(retryAfterMs(res.headers.get('retry-after')) ?? 60_000);
        continue;
      }
      consecutive429 = 0;

      if (res.ok) return parseBindings(await res.json());

      const body = await res.text();
      if (/TimeoutException/.test(body)) throw new QueryTimeoutError('WDQS query hit the server deadline');
      if (res.status < 500 || ++failures > maxRetries) {
        const reason = body.split('\n').find((l) => /Exception|Error/.test(l)) ?? body;
        throw new Error(`WDQS HTTP ${res.status}: ${reason.slice(0, 200).replace(/\s+/g, ' ')}`);
      }
      await sleep(2 ** failures * 1000);
    }
  }

  async function cached(sparql: string): Promise<Row[]> {
    const file = cacheDir ? join(cacheDir, `${createHash('sha256').update(sparql).digest('hex').slice(0, 24)}.json`) : null;
    if (file) {
      try {
        const rows = JSON.parse(readFileSync(file, 'utf8')) as Row[];
        stats.cacheHits++;
        return rows;
      } catch {
        // Not cached yet.
      }
    }
    const rows = await send(sparql);
    if (file) writeFileSync(file, JSON.stringify(rows));
    return rows;
  }

  return {
    stats,
    query(sparql) {
      const next = queue.then(() => cached(sparql));
      queue = next.catch(() => undefined);
      return next;
    },
  };
}
