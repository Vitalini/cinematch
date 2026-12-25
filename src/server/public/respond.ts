import type { z } from 'zod';

type PublicErrorCode = 'invalid_json' | 'invalid_request' | 'forbidden' | 'model_unavailable';

export const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export const fail = (status: number, code: PublicErrorCode, message: string, issues?: unknown): Response => json({ error: { code, message, ...(issues != null && { issues }) } }, status);

/** The body of a request by its schema, or the 400 answer. */
export async function readBody<S extends z.ZodType>(req: Request, schema: S): Promise<{ ok: true; value: z.output<S> } | { ok: false; res: Response }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, res: fail(400, 'invalid_json', 'The body is not valid JSON.') };
  }
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  return { ok: false, res: fail(400, 'invalid_request', 'The body does not match the schema.', issues) };
}
