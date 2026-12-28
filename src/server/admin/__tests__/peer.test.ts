import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isLocal } from '../access.ts';
import { installPeerTag, PEER_HEADER, peerStamp, stampedPeer } from '../peer.ts';

let server: http.Server;
let port: number;
/** The answers to requests that the server accepted before the install and handled after it. */
let early: string[];

const ask = async (headers: Record<string, string> = {}, path = '/') => (await fetch(`http://127.0.0.1:${port}${path}`, { headers })).text();

beforeAll(async () => {
  // Next.js accepts requests while it starts and holds them until the instrumentation has run.
  let start = () => {};
  const started = new Promise<void>((resolve) => (start = resolve));
  let accepted = 0;
  let allAccepted = () => {};
  const waiting = new Promise<void>((resolve) => (allAccepted = resolve));
  server = http.createServer(async (req, res) => {
    if (++accepted === 3) allAccepted();
    if (req.url === '/neighbour') Object.defineProperty(req.socket, 'remoteAddress', { value: '192.168.1.20' });
    await started;
    // A later request must not reuse the socket with the changed address.
    res.setHeader('connection', 'close');
    res.end(String(stampedPeer(req.headers[PEER_HEADER] as string | undefined)));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  const answers = Promise.all([ask(), ask({ [PEER_HEADER]: '203.0.113.9' }), ask({}, '/neighbour')]);
  await waiting;
  installPeerTag();
  start();
  early = await answers;
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('the peer tag', () => {
  it('carries the socket address and replaces a forged value', async () => {
    expect(await ask()).toBe('127.0.0.1');
    expect(await ask({ [PEER_HEADER]: '203.0.113.9' })).toBe('127.0.0.1');
  });

  it('covers a request that was accepted before the install and is still waiting, with the address of its own socket', () => {
    expect(early).toEqual(['127.0.0.1', '127.0.0.1', '192.168.1.20']);
  });

  it.each<[string, unknown]>([
    ['are missing', undefined],
    ['throw', () => { throw new Error('gone'); }],
    ['give no list', () => 5],
    ['give an empty entry', () => [null]],
    ['give a response without its request', () => [{ _httpMessage: Object.create(http.ServerResponse.prototype) }]],
  ])('installs without an error when the Node.js internals %s, and tags later requests', async (_, handles) => {
    vi.stubGlobal('process', Object.create(process, { _getActiveHandles: { value: handles } }));
    try {
      expect(() => installPeerTag()).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(await ask()).toBe('127.0.0.1');
  });

  it('does not verify a client value that was never replaced', () => {
    const host = 'localhost:4310';
    for (const forged of ['127.0.0.1', '127.0.0.1 x', `127.0.0.1 ${'A'.repeat(43)}`, peerStamp('10.0.0.5').replace('10.0.0.5', '127.0.0.1')]) {
      expect(stampedPeer(forged), forged).toBeNull();
      expect(isLocal(new Headers({ [PEER_HEADER]: forged, host })), forged).toBe(false);
    }
    expect(isLocal(new Headers({ [PEER_HEADER]: peerStamp('127.0.0.1'), host }))).toBe(true);
  });
});
