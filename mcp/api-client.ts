import { z } from 'zod';

/** The version of the HTTP API the tools speak to. */
const API_PATH = 'api/public/v1';
const DEFAULT_URL = 'http://localhost:4310';
const TIMEOUT_MS = 30_000;
const MAX_BYTES = 1024 * 1024;

/** A failed call, with a text for the model: what happened and what to do next. It never holds what the app or a library reported by itself. */
export class CallFailed extends Error {}

export interface ApiCall {
  method: 'GET' | 'POST';
  /** Under `/api/public/v1`, with `{name}` for a field of the input. */
  path: string;
  /** The checked input: the body of a POST, the path and query parameters of a GET. */
  input: Record<string, unknown>;
  /** The shape of a good answer. */
  output: z.ZodType;
}

const WRONG_SERVICE = 'CINEMATCH_URL points at another service or at another version of CineMatch. Set it to the address of the running app.';
const TOO_BUSY = `CineMatch is busy: no full answer in ${TIMEOUT_MS / 1000} seconds. Try again later.`;

/** Every loopback form `URL` leaves: it writes each IPv4 address with four numbers. */
const isLoopbackHost = (host: string) => host === 'localhost' || host === '[::1]' || /^127(\.\d+){3}$/.test(host);

/** The address of the app. A refusal does not repeat the setting, which can hold a password. */
export function baseUrl(setting: string | undefined): URL {
  const url = URL.parse(setting?.trim() || DEFAULT_URL);
  if (!url || !['http:', 'https:'].includes(url.protocol)) throw new CallFailed('CINEMATCH_URL is not a web address. Set it to one such as http://localhost:4310.');
  if (url.username || url.password) throw new CallFailed('CINEMATCH_URL must not hold a user name or a password. Remove them.');
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) throw new CallFailed('CINEMATCH_URL uses http to another machine, so the request would travel unprotected. Use https, or an app on this machine.');
  return new URL(`${url.origin}${url.pathname.replace(/\/*$/, '/')}`);
}

function requestOf(base: URL, { method, path, input }: ApiCall): [URL, RequestInit] {
  const rest = new Map(Object.entries(input).filter(([, value]) => value !== undefined));
  const filled = path.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = String(rest.get(name));
    rest.delete(name);
    return encodeURIComponent(value);
  });
  const url = new URL(`${API_PATH}${filled}`, base);
  if (method === 'POST') return [url, { method, headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(input) }];
  for (const [name, value] of rest) url.searchParams.set(name, String(value));
  return [url, { method, headers: { accept: 'application/json' } }];
}

/** The JSON of an answer; undefined when it is no JSON or larger than 1 MB. */
async function jsonOf(res: Response): Promise<unknown> {
  if (!/^application\/json\s*(;|$)/i.test(res.headers.get('content-type') ?? '')) {
    await res.body?.cancel();
    return undefined;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop closes the connection.
  for await (const chunk of res.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) return undefined;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined;
  }
}

/** The part of an error answer the texts need. The code is open: a later version of the app may add one. */
const errorBody = z.object({ error: z.object({ code: z.string(), issues: z.array(z.object({ path: z.string(), message: z.string() })).optional() }) });

function failureText(res: Response, body: unknown): string {
  const error = errorBody.safeParse(body).data?.error;
  const seconds = Number(res.headers.get('retry-after'));
  const wait = seconds > 0 ? `Wait ${seconds} seconds, then call again.` : 'Wait a minute, then call again.';
  if (res.status === 403) return 'CineMatch does not answer this caller. The operator of the app sets who may call it with PUBLIC_API.';
  if (res.status === 429) return `Too many calls in the last minute. ${wait}`;
  if (error?.code === 'busy') return `CineMatch has too much work at once. ${wait}`;
  if (error?.code === 'maintenance') return `CineMatch is restoring its database. ${wait}`;
  if (error?.code === 'model_unavailable') return 'CineMatch cannot read typed text: its language model did not load. Use `mood` instead of `text`, or run `npm run model:fetch` in the CineMatch folder.';
  if (error?.code === 'unknown_film') return 'No such film, or it does not suit this `ageBand`. Find the id with `search_films`, or check `ageBand`.';
  if (res.status >= 500) return 'CineMatch failed on this call. The log of the app has the class of the error.';
  if (!error) return WRONG_SERVICE;
  const issues = (error.issues ?? []).map(({ path, message }) => (path ? `${path}: ${message}` : message));
  return `CineMatch refused the input. ${issues.length ? `${issues.join('; ')}. ` : ''}Correct it and call again.`;
}

/** Sends one call to the app and gives its JSON, unchanged. Every failure is a `CallFailed`. */
export async function callApi(setting: string | undefined, call: ApiCall, cancelled: AbortSignal, timeoutMs = TIMEOUT_MS): Promise<Record<string, unknown>> {
  const base = baseUrl(setting);
  const [url, init] = requestOf(base, call);
  const late = AbortSignal.timeout(timeoutMs);
  let res: Response;
  let body: unknown;
  try {
    res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.any([cancelled, late]) });
    body = await jsonOf(res);
  } catch {
    if (late.aborted) throw new CallFailed(TOO_BUSY);
    throw new CallFailed(`No connection to CineMatch at ${base.origin}. Start the app with \`npm run start\` in the CineMatch folder and keep it running, or set CINEMATCH_URL to its address.`);
  }
  if (res.status >= 300 && res.status < 400) throw new CallFailed('CINEMATCH_URL leads to a redirect, which is not followed. Set it to the final address of the app.');
  if (!res.ok) throw new CallFailed(failureText(res, body));
  if (!call.output.safeParse(body).success) throw new CallFailed(WRONG_SERVICE);
  return body as Record<string, unknown>;
}
