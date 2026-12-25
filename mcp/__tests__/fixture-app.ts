import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { installPeerTag } from '../../src/server/admin/peer.ts';
import { send, type Call } from '../../src/server/public/__tests__/helpers.ts';

export interface TestApp {
  url: string;
  /** The method and the path with its query of every request, in order. */
  calls: string[];
  close(): Promise<void>;
}

/** An HTTP server on a free port of this machine. */
export async function listen(answer: (req: http.IncomingMessage, res: http.ServerResponse) => unknown): Promise<TestApp> {
  const calls: string[] = [];
  const server = http.createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`);
    answer(req, res);
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}

const PREFIX = '/api/public/v1/';

/** The real public routes on a real port. The test file mocks `getRuntime` with the fixture catalogue. */
export function fixtureApp(): Promise<TestApp> {
  installPeerTag();
  return listen(async (req, res) => {
    const body = await text(req);
    // `send` writes its own stamp and host first, so what arrived here wins.
    const path = req.url!.slice(PREFIX.length);
    const call: Call = body ? [path, JSON.parse(body) as object] : [path];
    const answer = await send(call, req.headers as Record<string, string>);
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(await answer.text());
  });
}
