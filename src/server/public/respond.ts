import type { z } from 'zod';
import { ENGINE_VERSION } from '../../engine/weights.ts';
import type { PublicRuntime } from './runtime.ts';
import { DEFAULT_BAND, type AgeBand, type Common } from './schemas.ts';

type PublicErrorCode = 'invalid_json' | 'invalid_request' | 'forbidden' | 'unknown_film' | 'model_unavailable';

export const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export const fail = (status: number, code: PublicErrorCode, message: string, issues?: unknown): Response => json({ error: { code, message, ...(issues != null && { issues }) } }, status);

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
  return { ok: false, res: fail(400, 'invalid_request', message, issues) };
}

/** The body of a request by its schema, or the 400 answer. */
export async function readBody<S extends z.ZodType>(req: Request, schema: S): Promise<Read<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, res: fail(400, 'invalid_json', 'The body is not valid JSON.') };
  }
  return check(raw, schema, 'The body does not match the schema.');
}

/** The query and the path parameters of a request by their schema, or the 400 answer. A name given twice is a list, and no parameter takes one. */
export function readParams<S extends z.ZodType>(req: Request, schema: S, path: Record<string, string> = {}): Read<S> {
  const given = new Map<string, string | string[]>(Object.entries(path));
  for (const [name, value] of new URL(req.url).searchParams) given.set(name, given.has(name) ? [given.get(name)!, value].flat() : value);
  return check(Object.fromEntries(given), schema, 'The parameters do not match the schema.');
}
