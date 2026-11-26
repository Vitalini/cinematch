import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installPeerTag, PEER_HEADER } from '../peer.ts';

let server: http.Server;
let port: number;

beforeAll(async () => {
  installPeerTag();
  server = http.createServer((req, res) => res.end(String(req.headers[PEER_HEADER] ?? '')));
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
});
