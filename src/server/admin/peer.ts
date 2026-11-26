import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

/**
 * The socket peer address of every request, as a header route handlers can read. Next.js does not
 * pass the socket on, so `emit` of the HTTP servers is wrapped: on each `request` event the header
 * is set from `req.socket.remoteAddress`, replacing any value the client sent. The value is signed
 * with a random key of this process, so a client value that reaches a handler unreplaced (a request
 * accepted before the wrapper was installed) does not verify. A request without a valid stamp is
 * not local, so a missing install fails closed.
 */
export const PEER_HEADER = 'x-cinematch-peer';

const INSTALLED = Symbol.for('cinematch.peer-tag');
// Held on globalThis: the instrumentation and the route handlers are separate bundles in one process.
const KEY = Symbol.for('cinematch.peer-key');

function processKey(): Buffer {
  const holder = globalThis as { [KEY]?: Buffer };
  return (holder[KEY] ??= randomBytes(32));
}

/** `<address> <HMAC of the address>`: the header value the wrapper sets. */
export const peerStamp = (address: string): string => `${address} ${createHmac('sha256', processKey()).update(address).digest('base64url')}`;

/** The address of a stamp this process signed, or null for a missing or forged value. */
export function stampedPeer(value: string | null | undefined): string | null {
  if (!value) return null;
  const space = value.lastIndexOf(' ');
  if (space <= 0) return null;
  const address = value.slice(0, space);
  const given = Buffer.from(value);
  const expected = Buffer.from(peerStamp(address));
  return given.length === expected.length && timingSafeEqual(given, expected) ? address : null;
}

export function installPeerTag(): void {
  for (const proto of [http.Server.prototype, https.Server.prototype] as Array<http.Server & { [INSTALLED]?: boolean }>) {
    if (proto[INSTALLED]) continue;
    const emit = proto.emit;
    proto.emit = function (this: http.Server, event: string | symbol, ...args: unknown[]) {
      if (event === 'request') {
        const req = args[0] as http.IncomingMessage;
        const peer = req.socket?.remoteAddress;
        if (peer) req.headers[PEER_HEADER] = peerStamp(peer);
        else delete req.headers[PEER_HEADER];
      }
      return emit.call(this, event, ...args);
    } as typeof emit;
    proto[INSTALLED] = true;
  }
}
