import { z } from 'zod';
import { adminToken, loadEnv } from '../../config/env.ts';
import { gated } from '../gate.ts';
import { cookieSecret, getRuntime, type Runtime } from '../runtime.ts';
import { readCookie } from '../session.ts';
import { accessOf, ADMIN_COOKIE, type Access, type AccessConfig } from './access.ts';

export type AdminErrorCode =
  | 'invalid_json'
  | 'invalid_request'
  | 'unauthorized'
  | 'cross_origin'
  | 'unsupported_media_type'
  | 'too_many_attempts'
  | 'not_found'
  | 'job_running'
  | 'golden_title'
  | 'already_in_catalog'
  | 'not_available'
  | 'model_unavailable'
  | 'lookup_failed'
  | 'server_error';

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
}

export const fail = (status: number, code: AdminErrorCode, message: string, extra: Record<string, unknown> = {}) => json({ error: { code, message, ...extra } }, status);

/** What an unknown route answers, so a disabled admin looks absent. */
export const notFound = () => new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });

/** A failure a handler throws to answer with its code, e.g. a 409 from a deep helper. */
export class AdminError extends Error {
  constructor(
    readonly status: number,
    readonly code: AdminErrorCode,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

let config: AccessConfig | null = null;

/** ADMIN_TOKEN and the cookie secret, read once per process. A short token logs a warning and stays off. */
export function accessConfig(): AccessConfig {
  if (config) return config;
  const env = loadEnv();
  const { token, tooShort } = adminToken(env);
  if (tooShort) console.warn('[cinematch] ADMIN_TOKEN is shorter than 24 characters and is ignored; the admin stays off for non-local requests.');
  config = { token, secret: cookieSecret(env.COOKIE_SECRET) };
  return config;
}

/** For tests: a fixed configuration instead of the environment. */
export function setAccessConfig(next: AccessConfig | null): void {
  config = next;
}

export const accessOfRequest = (req: Request): Access => accessOf(req.headers, readCookie(req.headers.get('cookie'), ADMIN_COOKIE), accessConfig());

const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** The server's own origin as the browser sees it; a proxy reports it in the forwarding headers. */
export function ownOrigin(req: Request): string {
  const url = new URL(req.url);
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || url.protocol.replace(':', '');
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || url.host;
  return `${proto}://${host}`;
}

export const isHttps = (req: Request) => ownOrigin(req).startsWith('https:');

/** A mutation must come from a page of this server and carry JSON (which forces a CORS preflight). */
export function refuseCrossSite(req: Request): Response | null {
  if (!MUTATIONS.has(req.method)) return null;
  if (req.headers.get('origin') !== ownOrigin(req)) return fail(403, 'cross_origin', 'This request must come from the admin pages of this server.');
  const type = req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') return fail(415, 'unsupported_media_type', 'Send the request as application/json.');
  return null;
}

export interface AdminRequest<P> {
  req: Request;
  params: P;
}
export interface AdminContext<P> extends AdminRequest<P> {
  rt: Runtime;
}

type NextContext<P> = { params: Promise<P> };
type NextHandler<P> = (req: Request, next: NextContext<P>) => Promise<Response>;

/** Access, the same-origin rule, then the handler with its errors as JSON; `gate` wraps the handler. */
function guarded<P>(handler: (r: AdminRequest<P>) => Promise<Response>, gate: (run: () => Promise<Response>) => Promise<Response>): NextHandler<P> {
  return async (req, next) => {
    let access: Access;
    try {
      access = accessOfRequest(req);
    } catch (err) {
      console.error('[cinematch] admin access check failed', err instanceof Error ? err.message : err);
      return notFound();
    }
    if (access.mode === 'off') return notFound();
    if (!access.allowed) return fail(401, 'unauthorized', 'Log in to the admin first.');
    const refused = refuseCrossSite(req);
    if (refused) return refused;
    return gate(async () => {
      try {
        return await handler({ req, params: ((await next?.params) ?? {}) as P });
      } catch (err) {
        if (err instanceof AdminError) return fail(err.status, err.code, err.message, err.extra);
        console.error('[cinematch] admin', err instanceof Error ? err.message : err);
        return fail(500, 'server_error', 'The server could not answer this request.');
      }
    });
  };
}

/**
 * Every admin API handler runs through this: the access mode (404 when off, 401 without a valid
 * admin cookie in token mode), the same-origin JSON rule for mutations, the maintenance gate,
 * then the handler, with JSON errors `{ error: { code, message } }`.
 */
export const adminRoute = <P = Record<string, never>>(handler: (ctx: AdminContext<P>) => Promise<Response>): NextHandler<P> =>
  guarded<P>(async (r) => handler({ ...r, rt: await getRuntime() }), gated);

/** The same guard for a handler that reads only memory (the job status), served also during maintenance. */
export const adminMemoryRoute = <P = Record<string, never>>(handler: (r: AdminRequest<P>) => Promise<Response>): NextHandler<P> => guarded<P>(handler, (run) => run());

/** Parses a JSON body with a zod schema; throws a 400 `AdminError` on failure. */
export async function readJson<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new AdminError(400, 'invalid_json', 'The body is not valid JSON.');
  }
  return parseOr400(schema, raw);
}

export function parseOr400<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new AdminError(400, 'invalid_request', 'The request does not match the schema.', {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return parsed.data;
}
