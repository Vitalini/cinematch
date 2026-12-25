import type { z } from 'zod';
import { ENGINE_VERSION } from '../../engine/weights.ts';
import type { PublicRuntime } from './runtime.ts';
import { DEFAULT_BAND, type AgeBand, type Common } from './schemas.ts';

type PublicErrorCode =
  | 'invalid_json'
  | 'invalid_request'
  | 'forbidden'
  | 'unknown_film'
  | 'request_timeout'
  | 'body_too_large'
  | 'unsupported_media_type'
  | 'rate_limited'
  | 'busy'
  | 'model_unavailable';

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

export const fail = (status: number, code: PublicErrorCode, message: string, { issues, headers }: { issues?: unknown; headers?: Record<string, string> } = {}): Response =>
  json({ error: { code, message, ...(issues != null && { issues }) } }, status, headers);

/** Too much work at once: no free slot, the deadline of a call, or the limit of all callers together. */
export const busy = (retryAfterS = 5) => fail(503, 'busy', 'The server is busy. Try again in a moment.', { headers: { 'retry-after': String(retryAfterS) } });

/** One answer for an unknown id, a hidden film and a film outside the age band, so it does not say which case applies. */
export const unknownFilm = () => fail(404, 'unknown_film', 'No such film, or not for this age band.');

/** The fields every answer has. */
export const commonFields = (rt: PublicRuntime, ageBand: AgeBand | undefined): Common => ({
  engineVersion: ENGINE_VERSION,
  catalogVersion: rt.catalogVersion,
  attribution: 'Film facts from Wikidata (CC0). Mood tags and age estimates from CineMatch (CC0).',
  audience: { ageBand: ageBand ?? DEFAULT_BAND, assumed: ageBand == null },
});

type Read<S extends z.ZodType> = { ok: true; value: z.output<S> } | { ok: false; res: Response };

function check<S extends z.ZodType>(raw: unknown, schema: S, message: string): Read<S> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  return { ok: false, res: fail(400, 'invalid_request', message, { issues }) };
}

const BODY_MAX_BYTES = 16 * 1024;
const BODY_MS = 5_000;

/** The rest of a refused body is not read, so its connection cannot carry another request. */
const CLOSE = { headers: { connection: 'close' } };

/** The text of a body, counted while it arrives: a `Content-Length` can be absent or wrong. */
async function bodyText(req: Request): Promise<{ ok: true; text: string } | { ok: false; res: Response }> {
  const tooLarge = () => ({ ok: false as const, res: fail(413, 'body_too_large', 'The body is larger than 16 KB.', CLOSE) });
  if (Number(req.headers.get('content-length')) > BODY_MAX_BYTES) return tooLarge();
  const reader = req.body?.getReader();
  if (!reader) return { ok: true, text: '' };
  let late = false;
  // A cancelled reader ends the read that waits.
  const cancel = () => void reader.cancel().catch(() => {});
  const timer = setTimeout(() => {
    late = true;
    cancel();
  }, BODY_MS);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      bytes += part.value.byteLength;
      if (bytes > BODY_MAX_BYTES) {
        cancel();
        return tooLarge();
      }
      chunks.push(part.value);
    }
  } finally {
    clearTimeout(timer);
  }
  if (late) return { ok: false, res: fail(408, 'request_timeout', 'The body did not arrive in time.', CLOSE) };
  return { ok: true, text: new TextDecoder().decode(Buffer.concat(chunks)) };
}

/** The body of a request by its schema, or the error answer. */
export async function readBody<S extends z.ZodType>(req: Request, schema: S): Promise<Read<S>> {
  if (!/^application\/json\s*(;|$)/i.test(req.headers.get('content-type') ?? '')) return { ok: false, res: fail(415, 'unsupported_media_type', 'Send the body as application/json.') };
  let raw: unknown;
  try {
    const body = await bodyText(req);
    if (!body.ok) return body;
    raw = JSON.parse(body.text);
  } catch {
    return { ok: false, res: fail(400, 'invalid_json', 'The body is not valid JSON.') };
  }
  return check(raw, schema, 'The body does not match the schema.');
}

/** The query and the path parameters of a request by their schema, or the 400 answer. A name given twice is a list, and no parameter takes one. */
export function readParams<S extends z.ZodType>(req: Request, schema: S, path: Record<string, string | string[] | undefined> = {}): Read<S> {
  const given = new Map<string, string | string[] | undefined>(Object.entries(path));
  for (const [name, value] of new URL(req.url).searchParams) given.set(name, given.has(name) ? [given.get(name)!, value].flat() : value);
  return check(Object.fromEntries(given), schema, 'The parameters do not match the schema.');
}
