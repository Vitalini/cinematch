import { isIP } from 'node:net';
import type { Env } from '../../config/env.ts';
import { isLocal, isLoopback, isLoopbackName } from '../admin/access.ts';
import { PEER_HEADER, stampedPeer } from '../admin/peer.ts';

/**
 * Who may call the public API:
 * - `local`, the default: this machine only, and no web page of another site in its browser.
 * - `open`: every address. It is anonymous access, not a login.
 * - `off`: nobody.
 */
export interface PublicAccess {
  mode: 'off' | 'local' | 'open';
  /** `open` mode only: the operator's own proxy on this machine writes the last `X-Forwarded-For` entry. */
  trustProxy: boolean;
}

export const publicAccess = (env: Pick<Env, 'PUBLIC_API' | 'PUBLIC_API_TRUST_PROXY'>): PublicAccess => ({
  mode: env.PUBLIC_API ?? 'local',
  trustProxy: env.PUBLIC_API_TRUST_PROXY ?? false,
});

/** All callers on this machine count as one address, whichever loopback form they use. */
export const LOOPBACK = '127.0.0.1';

/** The eight groups of a valid IPv6 address, without leading zeros; an embedded IPv4 address is two of them. */
function groupsOf(address: string): string[] {
  const [head = '', tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split('::');
  const before = head ? head.split(':') : [];
  if (tail === undefined) return before;
  const after = tail ? tail.split(':') : [];
  return [...before, ...Array<string>(8 - before.length - after.length).fill('0'), ...after];
}

/**
 * The form the limits count an address by, or null for a text that is no address: an IPv4 address,
 * also one that arrives mapped into IPv6, or the /64 of an IPv6 address, which is one customer's.
 */
export function canonicalAddress(raw: string): string | null {
  const address = raw.trim().replace(/%.*$/, '');
  const version = isIP(address);
  if (!version) return null;
  if (isLoopback(address)) return LOOPBACK;
  if (version === 4) return address;
  const groups = groupsOf(address);
  if (groups.slice(0, 5).some((g) => g !== '0') || groups[5] !== 'ffff') return `${groups.slice(0, 4).join(':')}::/64`;
  const v4 = groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join('.');
  return isLoopback(v4) ? LOOPBACK : v4;
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    return isLoopbackName(new URL(origin).hostname);
  } catch {
    return false;
  }
}

export interface Caller {
  /** The address the limits count. */
  address: string;
  /** The CORS headers of every answer to this caller. */
  cors: Record<string, string>;
}

const EXPOSED = { 'access-control-expose-headers': 'Retry-After' };

/** The caller behind a request, or null when this server does not answer it. */
export function callerOf(headers: Headers, { mode, trustProxy }: PublicAccess): Caller | null {
  if (mode === 'local') {
    // A web page of any site also calls from this machine, so the browser's own headers decide.
    if (!isLocal(headers) || headers.get('sec-fetch-site') === 'cross-site') return null;
    const origin = headers.get('origin');
    if (origin == null) return { address: LOOPBACK, cors: {} };
    return isLoopbackOrigin(origin) ? { address: LOOPBACK, cors: { 'access-control-allow-origin': origin, vary: 'Origin', ...EXPOSED } } : null;
  }
  const peer = mode === 'open' ? canonicalAddress(stampedPeer(headers.get(PEER_HEADER)) ?? '') : null;
  if (!peer) return null;
  const cors = { 'access-control-allow-origin': '*', ...EXPOSED };
  if (!trustProxy) return { address: peer, cors };
  // Only the proxy on this machine is believed. A call without its entry is not refused: the MCP
  // server on this machine sends none. It shares the loopback address, which can only be stricter.
  if (peer !== LOOPBACK) return null;
  return { address: canonicalAddress(headers.get('x-forwarded-for')?.split(',').at(-1) ?? '') ?? LOOPBACK, cors };
}
