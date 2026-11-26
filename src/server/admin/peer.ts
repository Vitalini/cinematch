import http from 'node:http';
import https from 'node:https';

/**
 * The socket peer address of every request, as a header route handlers can read. Next.js does not
 * pass the socket on, so `emit` of the HTTP servers is wrapped: on each `request` event the header
 * is set from `req.socket.remoteAddress`, replacing any value the client sent. The admin treats a
 * request without the header as not local, so a missing install fails closed.
 */
export const PEER_HEADER = 'x-cinematch-peer';

const INSTALLED = Symbol.for('cinematch.peer-tag');

export function installPeerTag(): void {
  for (const proto of [http.Server.prototype, https.Server.prototype] as Array<http.Server & { [INSTALLED]?: boolean }>) {
    if (proto[INSTALLED]) continue;
    const emit = proto.emit;
    proto.emit = function (this: http.Server, event: string | symbol, ...args: unknown[]) {
      if (event === 'request') {
        const req = args[0] as http.IncomingMessage;
        const peer = req.socket?.remoteAddress;
        if (peer) req.headers[PEER_HEADER] = peer;
        else delete req.headers[PEER_HEADER];
      }
      return emit.call(this, event, ...args);
    } as typeof emit;
    proto[INSTALLED] = true;
  }
}
