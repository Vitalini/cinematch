import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { ServerResponse } from 'node:http';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DbHandle } from '../../src/db/client.ts';
import { fromRoot } from '../../src/paths.ts';
import { openCatalog, resetGuards, runtimeOn, TODAY } from '../../src/server/public/__tests__/helpers.ts';
import { OPERATIONS } from '../../src/server/public/openapi.ts';
import { getRuntime } from '../../src/server/runtime.ts';
import { baseUrl, callApi } from '../api-client.ts';
import { TOOLS } from '../tools.ts';
import { fixtureApp, listen, type TestApp } from './fixture-app.ts';

vi.mock('../../src/server/runtime.ts', async (original) => ({ ...(await original<typeof import('../../src/server/runtime.ts')>()), getRuntime: vi.fn() }));

/** The server configuration a page shows. */
const shown = (file: string) => (JSON.parse(/```json\n([^`]*mcpServers[^`]*)```/.exec(readFileSync(fromRoot(file), 'utf8'))![1]!) as { mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }> }).mcpServers.cinematch;
/** The one of the MCP page, with the folder of this checkout. */
const cinematch = shown('docs/mcp.md');
const COMMAND = { command: cinematch!.command, args: cinematch!.args.map((arg) => arg.replace('/absolute/path/to/cinematch', fromRoot())), cwd: tmpdir() };
const ERAS = { modern: { pin: '2026-07-28' }, legacy: 'legacy' } as const;

let h: DbHandle;
let app: TestApp;
/** Answers what `reply` says, to test the failures. */
let stub: TestApp;
let reply: (res: ServerResponse) => unknown;
const open: Client[] = [];

async function connect(url: string, era: keyof typeof ERAS = 'modern'): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode: ERAS[era] } });
  await client.connect(new StdioClientTransport({ ...COMMAND, env: { ...(process.env as Record<string, string>), CINEMATCH_URL: url } }));
  open.push(client);
  return client;
}

const textOf = (result: Awaited<ReturnType<Client['callTool']>>) => result.content.map((c) => (c.type === 'text' ? c.text : c.type)).join('\n');
/** The text of a call that must fail. */
async function failure(client: Client, name = 'search_films', args: Record<string, unknown> = { q: 'arrival' }): Promise<string> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError, textOf(result)).toBe(true);
  expect(result.structuredContent).toBeUndefined();
  return textOf(result);
}

beforeAll(async () => {
  vi.stubEnv('CINEMATCH_TODAY', TODAY);
  h = await openCatalog();
  vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h));
  resetGuards();
  app = await fixtureApp();
  stub = await listen((_req, res) => reply(res));
}, 120_000);
afterAll(async () => {
  await Promise.all(open.map((client) => client.close()));
  await Promise.all([app.close(), stub.close()]);
  vi.unstubAllEnvs();
  resetGuards();
  await h.close();
});

/** One call of each tool, and the HTTP call that gives the same answer. */
const CALLS: Array<[tool: string, args: Record<string, unknown>, path: string, body?: object]> = [
  ['recommend', { mood: 'cozy', ageBand: 'adult', taste: { loved: ['Q484048'] }, k: 3 }, 'recommend', { mood: 'cozy', ageBand: 'adult', taste: { loved: ['Q484048'] }, k: 3 }],
  ['search_films', { q: 'arival', limit: 5 }, 'films/search?q=arival&limit=5'],
  ['similar_films', { film: 'Arrival', modifiers: ['lighter'] }, 'similar', { film: 'Arrival', modifiers: ['lighter'] }],
  ['film_facts', { id: 'Q20382729', ageBand: 'adult' }, 'films/Q20382729?ageBand=adult'],
  ['fresh_films', { cinemaRelease: true, mood: 'feel_good', k: 2 }, 'fresh', { cinemaRelease: true, mood: 'feel_good', k: 2 }],
];

it('the README shows the same program, started in the root of the clone', () => {
  const { command, args } = shown('README.md')!;
  expect([command, '--prefix', '/absolute/path/to/cinematch', ...args]).toEqual([cinematch!.command, ...cinematch!.args]);
});

describe('the tools', () => {
  it('match the operations of the API', () => {
    const rows = OPERATIONS.filter(({ op }) => op.name !== 'openapi');
    const known = TOOLS.map(({ method, path, input, output }) => rows.find((r) => r.method === method && r.path === path && r.op.request === input && r.response === output)?.op.name);
    expect(known).toEqual(['recommend', 'search', 'similar', 'facts', 'fresh']);
    expect(rows).toHaveLength(TOOLS.length);
  });

  it.each(['modern', 'legacy'] as const)('answer as the API does, %s protocol', async (era) => {
    const client = await connect(app.url, era);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['recommend', 'search_films', 'similar_films', 'film_facts', 'fresh_films']);
    // An empty answer can come from the age band, so the text must not blame the catalogue.
    expect(tools.find((t) => t.name === 'fresh_films')!.description).toContain('passed the age band');
    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema).toMatchObject({ type: 'object', properties: { ageBand: { enum: expect.arrayContaining(['adult']) } } });
      expect(tool.outputSchema).toMatchObject({ type: 'object', properties: { attribution: { type: 'string' } } });
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
    }
    for (const [name, args, path, body] of CALLS) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, textOf(result)).toBeFalsy();
      const direct = await fetch(`${app.url}/api/public/v1/${path}`, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      expect(direct.status).toBe(200);
      expect(result.structuredContent).toEqual(await direct.json());
      expect(JSON.parse(textOf(result))).toEqual(result.structuredContent);
    }
  });

  it('serve two sessions at the same time', async () => {
    const clients = await Promise.all([connect(app.url), connect(app.url)]);
    const answers = await Promise.all(clients.map((c) => c.callTool({ name: 'film_facts', arguments: { id: 'Q20382729' } })));
    for (const answer of answers) expect(answer.structuredContent).toMatchObject({ film: { title: 'Arrival' }, audience: { ageBand: '16_17', assumed: true } });
  });
});

describe('a failed call', () => {
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) => (res: ServerResponse) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body));
  const error = (status: number, code: string, headers?: Record<string, string>, more: object = {}) => json(status, { error: { code, message: 'INTERNAL', ...more } }, headers);
  const page = (status: number) => (res: ServerResponse) => res.writeHead(status, { 'content-type': 'text/html' }).end('<p>INTERNAL</p>');

  const TEXTS: Array<[what: string, answer: typeof reply, text: RegExp]> = [
    ['403', error(403, 'forbidden'), /PUBLIC_API/],
    ['404 unknown_film', error(404, 'unknown_film'), /search_films.*ageBand/],
    ['429', error(429, 'rate_limited', { 'retry-after': '17' }), /Wait 17 seconds/],
    ['429 with no time', error(429, 'rate_limited'), /Wait a minute/],
    ['503 busy', error(503, 'busy', { 'retry-after': '5' }), /Wait 5 seconds/],
    ['503 maintenance', error(503, 'maintenance', { 'retry-after': '9' }), /restoring.*Wait 9 seconds/],
    ['503 model_unavailable', error(503, 'model_unavailable'), /`mood`.*npm run model:fetch/],
    ['500', error(500, 'server_error'), /log of the app/],
    ['502 of a proxy', page(502), /log of the app/],
    ['400', error(400, 'invalid_request', {}, { issues: [{ path: 'q', message: 'too short' }] }), /q: too short/],
    ['404 page', page(404), /another service/],
    ['an HTML answer', page(200), /another service/],
    ['broken JSON', (res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{"items": INTERNAL'), /another service/],
    ['a body that does not fit', json(200, { items: 'INTERNAL' }), /another service/],
    ['a body over 1 MB', json(200, { items: [], pad: 'INTERNAL'.repeat(200_000) }), /another service/],
    ['a redirect', (res) => res.writeHead(307, { location: `${app.url}/api/public/v1/films/search?q=arrival` }).end(), /redirect/],
  ];

  it('says what happened and what to do next', async () => {
    const client = await connect(stub.url);
    for (const [what, answer, expected] of TEXTS) {
      reply = answer;
      const before = app.calls.length;
      const said = await failure(client);
      expect(said, what).toMatch(expected);
      expect(said, what).not.toContain('INTERNAL');
      expect(app.calls.length, what).toBe(before);
    }
  });

  it('sends nothing for an input outside the limits', async () => {
    const client = await connect(stub.url);
    const before = stub.calls.length;
    expect(await failure(client, 'recommend', { mood: 'cozy', k: 11 })).toContain('k');
    expect(stub.calls.length).toBe(before);
  });

  it('says how to start the app when none runs', async () => {
    const gone = await listen(() => {});
    await gone.close();
    expect(await failure(await connect(gone.url))).toMatch(/npm run start.*CINEMATCH_URL/);
  });

  it('stops after the time limit', async () => {
    reply = () => {};
    const [, search] = TOOLS;
    await expect(callApi(stub.url, { ...search!, input: { q: 'arrival' } }, new AbortController().signal, 100)).rejects.toThrow(/busy/);
  });

  it('closes its request when the caller cancels', async () => {
    const client = await connect(stub.url);
    const cancel = new AbortController();
    const closed = new Promise<void>((done) => {
      reply = (res) => {
        res.on('close', done);
        cancel.abort();
      };
    });
    await expect(client.callTool({ name: 'search_films', arguments: { q: 'arrival' } }, { signal: cancel.signal })).rejects.toThrow();
    await closed;
  });
});

describe('CINEMATCH_URL', () => {
  it.each([
    ['file:///x', /not a web address/],
    ['films.example', /not a web address/],
    ['http://a:b@localhost', /user name/],
    ['http://192.0.2.1', /https/],
    ['http://127.example.com', /https/],
    ['http://localhost.example.com', /https/],
  ])('refuses %s and does not repeat it', (setting, expected) => {
    let said = '';
    try {
      baseUrl(setting);
    } catch (err) {
      said = (err as Error).message;
    }
    expect(said).toMatch(expected);
    expect(said).not.toContain(setting);
  });

  it.each([
    [undefined, 'http://localhost:4310/'],
    ['', 'http://localhost:4310/'],
    ['http://[::1]:5000', 'http://[::1]:5000/'],
    ['http://127.0.0.2:5000/', 'http://127.0.0.2:5000/'],
    ['https://films.example/app?x=1', 'https://films.example/app/'],
  ])('takes %s', (setting, expected) => expect(baseUrl(setting).href).toBe(expected));

  it('reaches the model as a tool error', async () => {
    expect(await failure(await connect('http://a:b@localhost'))).toMatch(/user name/);
  });
});

it('writes only protocol lines, and ends when its input ends', async () => {
  reply = (res) => res.writeHead(500).end();
  const child = spawn(COMMAND.command, COMMAND.args, { cwd: COMMAND.cwd, env: { ...process.env, CINEMATCH_URL: stub.url }, stdio: ['pipe', 'pipe', 'inherit'] });
  const ended = new Promise((done) => child.on('exit', (code, signal) => done({ code, signal })));
  const lines: string[] = [];
  const answered = new Promise<void>((done) => {
    let rest = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      const parts = (rest + chunk).split('\n');
      rest = parts.pop()!;
      lines.push(...parts);
      if (lines.some((line) => line.includes('"id":2'))) done();
    });
  });
  const write = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  write({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  write({ method: 'notifications/initialized' });
  write({ id: 2, method: 'tools/call', params: { name: 'search_films', arguments: { q: 'arrival' } } });
  await answered;
  child.stdin.end();
  expect(await ended).toEqual({ code: 0, signal: null });
  const messages = lines.map((line) => JSON.parse(line) as { jsonrpc: string; id: number; result?: { isError?: boolean } });
  expect(messages.map((m) => [m.jsonrpc, m.id])).toEqual([['2.0', 1], ['2.0', 2]]);
  expect(messages[1]!.result?.isError).toBe(true);
});
