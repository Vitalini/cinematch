import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { PEER_HEADER, stampedPeer } from './peer.ts';

/**
 * Who may use the admin:
 * - `local`: no ADMIN_TOKEN, local mode allowed (development, or ADMIN_LOCAL on a production
 *   server), and the request comes from this machine (socket peer, Host and forwarding headers all
 *   loopback). Open with no setup.
 * - `token`: ADMIN_TOKEN is set. Every request needs the admin cookie, also a local one.
 * - `off`: every other case, including an ADMIN_TOKEN that is too short. The admin answers 404.
 */
export type AdminMode = 'local' | 'token' | 'off';

export interface Access {
  mode: AdminMode;
  /** True in local mode, and in token mode with a valid admin cookie. */
  allowed: boolean;
}

export const ADMIN_COOKIE = 'cm_admin';
export const ADMIN_COOKIE_MAX_AGE_S = 30 * 24 * 60 * 60;

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** 127.0.0.0/8, ::1 and the IPv4-mapped forms of 127.0.0.0/8. */
export function isLoopback(address: string): boolean {
  const a = address.trim().toLowerCase();
  if (a === '::1' || a === '0:0:0:0:0:0:0:1') return true;
  const v4 = a.startsWith('::ffff:') ? a.slice('::ffff:'.length) : a;
  return isIP(v4) === 4 && v4.startsWith('127.');
}

/** The names of this machine in a `Host` or an `Origin`. */
export const isLoopbackName = (hostname: string) => LOOPBACK_NAMES.has(hostname);

/** The hostname of a Host header value, without the port. */
function hostnameOf(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  const colon = h.lastIndexOf(':');
  return colon >= 0 && h.indexOf(':') === colon ? h.slice(0, colon) : h;
}

/**
 * True only when the socket peer is loopback, the Host is a loopback name (no DNS rebinding),
 * no `Forwarded` header is present and every `X-Forwarded-For` entry is loopback (a local proxy
 * that reports its client). A request without a valid peer stamp is not local.
 */
export function isLocal(headers: Headers): boolean {
  const peer = stampedPeer(headers.get(PEER_HEADER));
  if (!peer || !isLoopback(peer)) return false;
  const host = headers.get('host');
  if (!host || !isLoopbackName(hostnameOf(host))) return false;
  if (headers.has('forwarded')) return false;
  const xff = headers.get('x-forwarded-for');
  return xff == null || xff.split(',').every((entry) => isLoopback(entry));
}

const digest = (value: string) => createHash('sha256').update(value).digest();

const mac = (expiry: number, token: string, secret: string) => createHmac('sha256', secret).update(`${expiry}.${digest(token).toString('base64url')}`).digest('base64url');

/** `<expiry ms>.<HMAC of the expiry and the token digest>`; a new token or secret voids it. */
export const signAdminCookie = (token: string, secret: string, now = Date.now()) => {
  const expiry = now + ADMIN_COOKIE_MAX_AGE_S * 1000;
  return `${expiry}.${mac(expiry, token, secret)}`;
};

export function verifyAdminCookie(value: string | undefined, token: string, secret: string, now = Date.now()): boolean {
  if (!value) return false;
  const dot = value.indexOf('.');
  const expiry = Number(value.slice(0, dot));
  if (dot < 0 || !Number.isSafeInteger(expiry) || expiry <= now) return false;
  const given = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(mac(expiry, token, secret));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Compares the SHA-256 digests, so neither the length nor the content leaks through timing. */
export const tokenMatches = (given: string, token: string) => timingSafeEqual(digest(given), digest(token));

export interface AccessConfig {
  /** The checked ADMIN_TOKEN, or null when unset or too short. */
  token: string | null;
  /** Whether a local request may open the admin without a token. */
  local: boolean;
  secret: string;
}

export function accessOf(headers: Headers, adminCookie: string | undefined, cfg: AccessConfig, now = Date.now()): Access {
  if (cfg.token) return { mode: 'token', allowed: verifyAdminCookie(adminCookie, cfg.token, cfg.secret, now) };
  return cfg.local && isLocal(headers) ? { mode: 'local', allowed: true } : { mode: 'off', allowed: false };
}

export const adminCookieHeader = (value: string, secure: boolean) =>
  `${ADMIN_COOKIE}=${value}; Path=/; Max-Age=${ADMIN_COOKIE_MAX_AGE_S}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
export const clearAdminCookieHeader = (secure: boolean) => `${ADMIN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;

export const LOGIN_LIMIT = 5;
const LOGIN_WINDOW_MS = 60_000;

/** Failed logins per peer in the last minute; the sixth in a minute is refused before the check. */
export function createLoginLimiter(limit = LOGIN_LIMIT, windowMs = LOGIN_WINDOW_MS) {
  const failures = new Map<string, number[]>();
  const recent = (peer: string, now: number) => (failures.get(peer) ?? []).filter((t) => now - t < windowMs);
  return {
    blocked(peer: string, now = Date.now()) {
      return recent(peer, now).length >= limit;
    },
    fail(peer: string, now = Date.now()) {
      failures.set(peer, [...recent(peer, now), now]);
    },
    clear(peer: string) {
      failures.delete(peer);
    },
  };
}
