import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Recorded HTTP answers for tests and the e2e server: a `fetch` that answers a request by its
 * method, URL and the SHA-256 of its body, and throws `fixture_missing` for any other request, so a
 * run with fixtures never reaches the network.
 */
export interface FixtureEntry {
  method?: string;
  url: string;
  /** SHA-256 hex of the request body; omitted for a request without one. */
  bodyHash?: string;
  status?: number;
  /** A JSON value, or a string sent as is. */
  body: unknown;
}

export class FixtureMissingError extends Error {
  readonly code = 'fixture_missing';
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const keyOf = (method: string, url: string, body: string | null) => `${method.toUpperCase()} ${url} ${body == null ? '' : sha256(body)}`;

export function fixtureFetch(entries: readonly FixtureEntry[]): typeof fetch {
  const byKey = new Map(entries.map((e) => [`${(e.method ?? 'GET').toUpperCase()} ${e.url} ${e.bodyHash ?? ''}`, e]));
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? init.body : null;
    const hit = byKey.get(keyOf(method, url, body));
    if (!hit) throw new FixtureMissingError(`fixture_missing: ${method} ${url}`);
    const text = typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body);
    return new Response(text, { status: hit.status ?? 200, headers: { 'content-type': typeof hit.body === 'string' ? 'text/plain' : 'application/json' } });
  }) as typeof fetch;
}

/** The fixture `fetch` named by `CINEMATCH_HTTP_FIXTURES`, or undefined for the real network. */
export function fixtureFetchFromEnv(file = process.env.CINEMATCH_HTTP_FIXTURES): typeof fetch | undefined {
  if (!file) return undefined;
  return fixtureFetch(JSON.parse(readFileSync(file, 'utf8')) as FixtureEntry[]);
}
