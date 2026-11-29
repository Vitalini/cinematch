import { z } from 'zod';
import { PEER_HEADER, stampedPeer } from './peer.ts';
import { adminCookieHeader, clearAdminCookieHeader, createLoginLimiter, signAdminCookie, tokenMatches } from './access.ts';
import { accessConfig, accessOfRequest, fail, isHttps, json, notFound, parseOr400, refuseCrossSite } from './http.ts';

const limiter = createLoginLimiter();
const loginBody = z.object({ token: z.string().min(1).max(1000) });

/** `GET /api/admin/status`: whether this browser may use the admin; the mode only when it may. */
export async function handleStatus(req: Request): Promise<Response> {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  const access = accessOfRequest(req);
  return json(access.allowed ? { available: true, mode: access.mode } : { available: false });
}

/** `POST /api/admin/session`: checks the token and sets the admin cookie. Token mode only. */
export async function handleLogin(req: Request): Promise<Response> {
  const { token, secret } = accessConfig();
  if (!token) return notFound();
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  const peer = stampedPeer(req.headers.get(PEER_HEADER)) ?? 'unknown';
  if (limiter.blocked(peer)) return fail(429, 'too_many_attempts', 'Too many failed attempts. Wait a minute and try again.');
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail(400, 'invalid_json', 'The body is not valid JSON.');
  }
  let given: string;
  try {
    given = parseOr400(loginBody, raw).token;
  } catch {
    return fail(400, 'invalid_request', 'Send { "token": "…" }.');
  }
  if (!tokenMatches(given, token)) {
    limiter.fail(peer);
    return fail(401, 'unauthorized', 'The token is not correct.');
  }
  limiter.clear(peer);
  return json({ ok: true }, 200, { 'set-cookie': adminCookieHeader(signAdminCookie(token, secret), isHttps(req)) });
}

/** `DELETE /api/admin/session`: removes the admin cookie. */
export async function handleLogout(req: Request): Promise<Response> {
  if (!accessConfig().token) return notFound();
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  return json({ ok: true }, 200, { 'set-cookie': clearAdminCookieHeader(isHttps(req)) });
}
