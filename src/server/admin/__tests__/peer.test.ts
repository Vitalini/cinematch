import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isLocal } from '../access.ts';
import { installPeerTag, PEER_HEADER, peerStamp, stampedPeer } from '../peer.ts';

let server: http.Server;
let port: number;

beforeAll(async () => {
  installPeerTag();
  server = http.createServer((req, res) => res.end(String(stampedPeer(req.headers[PEER_HEADER] as string | undefined))));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('the peer tag', () => {
  it('carries the socket address and replaces a forged value', async () => {
    const plain = await fetch(`http://127.0.0.1:${port}/`);
    expect(await plain.text()).toBe('127.0.0.1');
    const forged = await fetch(`http://127.0.0.1:${port}/`, { headers: { [PEER_HEADER]: '203.0.113.9' } });
    expect(await forged.text()).toBe('127.0.0.1');
  });

  it('does not verify a client value that was never replaced, e.g. one accepted before the install', () => {
    const host = 'localhost:4310';
    for (const forged of ['127.0.0.1', '127.0.0.1 x', `127.0.0.1 ${'A'.repeat(43)}`, peerStamp('10.0.0.5').replace('10.0.0.5', '127.0.0.1')]) {
      expect(stampedPeer(forged), forged).toBeNull();
      expect(isLocal(new Headers({ [PEER_HEADER]: forged, host })), forged).toBe(false);
    }
    expect(isLocal(new Headers({ [PEER_HEADER]: peerStamp('127.0.0.1'), host }))).toBe(true);
  });
});
