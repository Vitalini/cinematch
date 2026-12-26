import { globSync, readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeStep } from '../../../data/setup-state.ts';
import { STEP as ORIGIN_STEP } from '../../../data/wikidata/origin.ts';
import type { DbHandle } from '../../../db/client.ts';
import { film, filmText, person, tvSeries } from '../../../db/schema.ts';
import { fromRoot } from '../../../paths.ts';
import { behindGate } from '../../gate.ts';
import { getRuntime } from '../../runtime.ts';
import { errorResponse, ERRORS, type PublicErrorCode } from '../errors.ts';
import { openApiText, OPERATIONS } from '../openapi.ts';
import { breaks, documentedCalls, jsonSchema, operations, readDocument, resolved, wordless, type Node } from './document.ts';
import { fromHere, openCatalog, resetGuards, runtimeOn, send, TODAY, type Call } from './helpers.ts';

vi.mock('../../runtime.ts', async (original) => ({ ...(await original<typeof import('../../runtime.ts')>()), getRuntime: vi.fn() }));

const FROZEN = 'src/server/public/__tests__/public-v1.frozen.json';
const doc = readDocument();
const documented = Object.fromEntries(operations(doc));
type Row = (typeof OPERATIONS)[number];
const keyOf = ({ method, path }: Row) => `${method} ${path}`;
const ROWS = OPERATIONS.map((row): [string, Row] => [keyOf(row), row]);
let h: DbHandle;

beforeAll(async () => {
  vi.stubEnv('CINEMATCH_TODAY', TODAY);
  h = await openCatalog();
  await h.db.update(filmText).set({ leadExcerpt: 'Arrival is a film.', wpRevid: 1 }).where(eq(filmText.filmId, 'Q20382729'));
}, 120_000);
beforeEach(async () => void vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h)));
afterEach(() => void vi.useRealTimers());
afterAll(async () => {
  vi.unstubAllEnvs();
  resetGuards();
  await h.close();
});

describe('the description', () => {
  it('is the committed file, and the route serves it', async () => {
    expect(readFileSync(fromRoot('docs/openapi/public-v1.json'), 'utf8'), 'run npm run openapi').toBe(openApiText());
    expect(await (await send(['openapi.json'])).json()).toEqual(doc);
  });

  it('has one row for each route file, with its method and operation', () => {
    const files = globSync('src/app/api/public/**/*.{ts,tsx,js,jsx}', { cwd: fromRoot() }).map((file) => {
      const [, method, op] = /= publicRoute\('(\w+)', (\w+)\);/.exec(readFileSync(fromRoot(file), 'utf8')) ?? [];
      return `${method} ${file.replace(/^src\/app\/api\/public\/v1|\/route\.ts$/g, '').replace(/\[(\w+)\]/g, '{$1}')} ${op}`;
    });
    expect(files.sort()).toEqual(OPERATIONS.map((row) => `${keyOf(row)} ${row.op.name}`).sort());
  });

  it('describes every field', () => {
    const bare: string[] = [];
    const visit = (node: unknown, at: string) => {
      if (node === null || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (key === 'properties') for (const [name, field] of Object.entries<Node>(value)) if (!field.description) bare.push(`${at}.${name}`);
        visit(value, `${at}.${key}`);
      }
    };
    visit(doc.components.schemas, '');
    // The ends of a range are described by the range.
    expect(bare.filter((at) => !/Request\.properties\.(years|released)\.(from|to)$/.test(at))).toEqual([]);
  });
});

/** The paths of the fields a schema names. */
function namedFields(schema: Node, at = ''): string[] {
  const { properties = {}, items, anyOf = [] } = resolved(doc, schema);
  return [
    ...Object.entries<Node>(properties).flatMap(([name, field]) => [`${at}.${name}`, ...namedFields(field, `${at}.${name}`)]),
    ...(items ? namedFields(items, `${at}[]`) : []),
    ...anyOf.flatMap((option: Node) => namedFields(option, at)),
  ];
}

/** The paths of the fields a value has. */
function givenFields(value: unknown, at = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => givenFields(item, `${at}[]`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([name, field]) => [`${at}.${name}`, ...givenFields(field, `${at}.${name}`)]);
}

describe('real answers', () => {
  /** Calls that together give every field of the answers. */
  const CALLS: Record<string, Call[]> = {
    'POST /recommend': [
      ['recommend', { mood: 'cozy', company: 'solo', maxRuntimeMin: 120, years: { from: 1980, to: 2020 } }],
      ['recommend', { text: 'a comedy without romance', released: { from: '1980-01-01', to: '2020-12-31' }, taste: { loved: ['Q1'] } }],
      ['recommend', { mood: 'funny', company: 'kids' }],
      ['recommend', { text: 'films by Quentin Fixture' }],
      ['recommend', { text: 'something like Fixture Harbour' }],
      ['recommend', { text: 'films like Hereditarry', ageBand: 'adult' }],
      ['recommend', { text: 'films like Hereditary' }],
      ['recommend', { text: 'a crime series' }],
      ['recommend', { text: 'a silent French comedy under two hours, not a western' }],
    ],
    'POST /similar': [['similar', { film: 'the', ageBand: 'adult' }]],
    'POST /fresh': [['fresh', { taste: { loved: ['Q1'] } }]],
    'GET /films/search': [['films/search?q=paddington']],
    'GET /films/{id}': [['films/Q20382729']],
    'GET /openapi.json': [['openapi.json']],
  };

  beforeAll(async () => {
    await h.db.insert(person).values({ id: 'Q90000001', name: 'Quentin Fixture' });
    await h.db.update(film).set({ directorQids: ['Q90000001'] }).where(eq(film.id, 'Q20382729'));
    await h.db.insert(tvSeries).values({ id: 'Q90000002', title: 'Fixture Harbour' });
    await writeStep(h.db, ORIGIN_STEP, 'running');
  });
  afterAll(() => writeStep(h.db, ORIGIN_STEP, 'done'));

  it.each(ROWS)('%s gives the fields the description names, and no other', async (key, row) => {
    const schema = jsonSchema(documented[key]!.responses[200]);
    const given = new Set<string>();
    for (const call of CALLS[key]!) {
      const res = await send(call);
      const body = await res.json();
      expect(res.status, JSON.stringify([call, body])).toBe(200);
      row.response.parse(body);
      if (row.op.name !== 'openapi') for (const field of givenFields(body)) given.add(field);
    }
    expect([...given].sort()).toEqual([...new Set(namedFields(schema))].sort());
  });
});

describe('errors', () => {
  const routes = import.meta.glob<Record<string, (req: Request, context?: object) => Promise<Response>>>('../../../app/api/public/v1/**/route.ts');

  /** The documented example of an operation, sent to its route file with some parts changed. */
  async function call({ method, path, examples }: Row, { input = Object.values(examples)[0]!, body = JSON.stringify(input), headers = {} }: { input?: Row['examples'][string]; body?: BodyInit; headers?: Record<string, string> } = {}) {
    const file = await routes[`../../../app/api/public/v1${path.replace(/\{(\w+)\}/, '[$1]')}/route.ts`]!();
    const { id = 'Q1', ...query } = input;
    const isPost = method === 'POST';
    const url = `http://localhost/api/public/v1${path}${isPost ? '' : `?${new URLSearchParams(query as Record<string, string>)}`}`;
    const init = { method, headers: { ...fromHere(), 'content-type': 'application/json', ...headers }, ...(isPost && { body, duplex: 'half' }) };
    return file[method]!(new Request(url, init), { params: Promise.resolve(path.includes('{id}') ? { id } : {}) });
  }

  /** The second of two calls while `name` allows one a minute. */
  async function second(row: Row, name: string) {
    vi.stubEnv(name, '1');
    resetGuards();
    try {
      await call(row);
      return await call(row);
    } finally {
      vi.stubEnv(name, '10000');
      resetGuards();
    }
  }

  const PROVOKE: Record<PublicErrorCode, (row: Row) => Promise<Response>> = {
    invalid_json: (row) => call(row, { body: '{' }),
    invalid_request: (row) => call(row, { input: { nope: '1' } }),
    forbidden: (row) => call(row, { headers: { host: 'example.org' } }),
    unknown_film: (row) => call(row, { input: row.method === 'POST' ? { film: 'Q1' } : { id: 'Q1' } }),
    body_too_large: (row) => call(row, { body: ' '.repeat(16 * 1024 + 1) }),
    unsupported_media_type: (row) => call(row, { headers: { 'content-type': 'text/plain' } }),
    rate_limited: (row) => second(row, 'PUBLIC_API_RATE_PER_MIN'),
    busy: (row) => second(row, 'PUBLIC_API_TOTAL_PER_MIN'),
    async request_timeout(row) {
      if (row.method === 'GET') return call(row);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const res = call(row, { body: new ReadableStream() });
      await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
      await vi.advanceTimersByTimeAsync(5_000);
      vi.useRealTimers();
      return res;
    },
    async server_error(row) {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(getRuntime).mockRejectedValue(new Error('broken'));
      return call(row).finally(() => error.mockRestore());
    },
    async maintenance(row) {
      let release!: () => void;
      const restore = behindGate(() => new Promise<void>((resolve) => (release = resolve)));
      const res = await call(row);
      release();
      await restore;
      return res;
    },
    async model_unavailable(row) {
      vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h, { loadEmbedder: () => Promise.reject(new Error('no weights')) }));
      return call(row, row.op.name === 'recommend' ? { input: { text: 'a slow film about the sea' } } : {});
    },
  };

  it.each(ROWS)('%s gives each documented code, and no other', async (key, row) => {
    const { responses } = documented[key]!;
    const codes: Record<string, string[]> = {};
    for (const [status, res] of Object.entries<Node>(responses)) if (status !== '200') codes[status] = resolved(doc, jsonSchema(res)).properties.error.properties.code.enum;
    const given: Record<string, Set<string>> = {};
    for (const [code, provoke] of Object.entries(PROVOKE)) {
      vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h));
      const res = await provoke(row);
      const body = await res.json();
      if (res.status === 200) continue;
      const { error } = errorResponse.parse(body);
      (given[res.status] ??= new Set()).add(error.code);
      expect(res.headers.has('retry-after'), code).toBe('retryAfter' in ERRORS[error.code]);
      if (res.headers.has('retry-after')) expect(responses[res.status].headers).toHaveProperty('Retry-After');
    }
    const sorted = (by: Record<string, Iterable<string>>) => Object.fromEntries(Object.entries(by).map(([status, list]) => [status, [...list].sort()]));
    expect(sorted(given)).toEqual(sorted(codes));
  });
});

describe('the examples', () => {
  const calls = documentedCalls();

  it('cover every operation, and the pages have their own', () => {
    expect(new Set(calls.map(({ from }) => from.split(' ')[0]))).toEqual(new Set([...OPERATIONS.map(({ op }) => op.name), 'README.md', 'docs/api.md']));
    const shown = (file: string) => calls.filter(({ from }) => from.startsWith(file)).map(({ path }) => path.split('?')[0]);
    expect(shown('README.md')).toEqual(['recommend']);
    expect(shown('docs/api.md')).toEqual(['recommend', 'recommend', 'films/search', 'films/Q20382729']);
  });

  it('stand beside every error code in the API page', () => {
    const page = readFileSync(fromRoot('docs/api.md'), 'utf8');
    for (const [code, { status, when }] of Object.entries(ERRORS)) expect(page).toContain(`| ${status} | \`${code}\` | ${when} |`);
  });

  it.each(calls)('$from finds something', async ({ path, body }) => {
    const res = await send([path, body]);
    const answer = await res.json();
    expect(res.status, JSON.stringify(answer)).toBe(200);
    expect(answer.items?.length ?? 1).toBeGreaterThan(0);
  });
});

describe('version 1 only grows', () => {
  const frozen: Node = JSON.parse(readFileSync(fromRoot(FROZEN), 'utf8'));

  it('keeps all the frozen copy has, and the frozen copy has each addition', () => {
    expect(breaks(frozen, doc)).toEqual([]);
    expect(wordless(doc), `an addition: copy docs/openapi/public-v1.json to ${FROZEN}`).toEqual(wordless(frozen));
  });

  const changed = (change: (schemas: Node, paths: Node) => void) => {
    const copy = structuredClone(frozen);
    change(copy.components.schemas, copy.paths);
    return breaks(frozen, copy);
  };

  it.each<[string, (schemas: Node, paths: Node) => void, string]>([
    ['a removed field', (s) => delete s.Film.properties.year, 'GET /films/search 200.items[].year: gone'],
    ['a renamed field', (s) => ((s.Film.properties.length = s.Film.properties.runtimeMin), delete s.Film.properties.runtimeMin), 'GET /films/search 200.items[].runtimeMin: gone'],
    ['a changed type', (s) => (s.Film.properties.title.type = 'integer'), 'GET /films/search 200.items[].title: type was "string", is "integer"'],
    ['a field that may be missing', (s) => s.SearchAnswer.required.pop(), 'GET /films/search 200.audience: no longer always there'],
    ['a new required request field', (s) => (s.RecommendRequest.required = ['mood']), 'POST /recommend request.mood: now required'],
    ['a new required parameter', (_, p) => p['/films/search'].get.parameters.push({ name: 'lang', in: 'query', required: true, schema: { type: 'string' } }), 'GET /films/search request.lang: now required'],
    ['a tighter limit', (s) => (s.RecommendRequest.properties.k.maximum = 5), 'POST /recommend request.k: maximum was 10, is 5'],
    ['a removed request value', (s) => s.RecommendRequest.properties.mood.enum.shift(), 'POST /recommend request.mood: no longer cozy'],
    ['a removed error code', (_, p) => p['/recommend'].post.responses[400].content['application/json'].schema.properties.error.properties.code.enum.pop(), 'POST /recommend 400.error.code: no longer invalid_json'],
    ['a removed status', (_, p) => delete p['/recommend'].post.responses[413], 'POST /recommend 413: gone'],
    ['a removed operation', (_, p) => delete p['/similar'], 'POST /similar: gone'],
  ])('fails on %s', (_, change, message) => {
    expect(changed(change)).toContain(message);
  });

  it('passes an added answer field, an added optional request field, an added error code and new words', () => {
    expect(
      changed((s, p) => {
        s.Film.properties.countries = { type: 'array', items: { type: 'string' } };
        s.Film.required.push('countries');
        s.RecommendRequest.properties.language = { type: 'string' };
        p['/films/search'].get.responses[503].content['application/json'].schema.properties.error.properties.code.enum.push('sleeping');
        s.Film.properties.title.description = 'Another text.';
      }),
    ).toEqual([]);
  });
});
