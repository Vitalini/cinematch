import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { DbHandle } from '../../../db/client.ts';
import { fixtureCandidates } from '../../../engine/__tests__/fixture-source.ts';
import { peerStamp } from '../../admin/peer.ts';
import { behindGate } from '../../gate.ts';
import { getRuntime, type Runtime } from '../../runtime.ts';
import { json } from '../respond.ts';
import { publicRoute, type Operation } from '../route.ts';
import type { PublicRuntime } from '../runtime.ts';
import { openCatalog, post, recordQueries, resetGuards, runtimeOn, send, TODAY } from './helpers.ts';

vi.mock('../../runtime.ts', async (original) => ({ ...(await original<typeof import('../../runtime.ts')>()), getRuntime: vi.fn() }));

const anyBody = z.object({}).loose();
type Answer = Operation<typeof anyBody>['answer'];
const route = (answer: Answer, slot: 'engine' | 'lookup' = 'engine') => publicRoute('POST', { name: 'stub', slot, request: anyBody, answer }).POST;
const ok = () => json({ ok: true });

let testOver = false;
const allEnds: Array<() => void> = [];

/** A handler whose calls end when the test says so, or with the test. */
function held() {
  const ends: Array<() => void> = [];
  const answer: Answer = () =>
    new Promise((resolve) => {
      const end = () => resolve(ok());
      if (testOver) return end();
      ends.push(end);
      allEnds.push(end);
    });
  return { answer, ends };
}

/** The status of each answer once it is there; `null` while the call waits or runs. */
function track(calls: Array<Promise<Response>>) {
  const states: Array<number | null> = calls.map(() => null);
  calls.forEach((c, i) => void c.then((r) => (states[i] = r.status)));
  return states;
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const from = (address: string) => ({ 'x-cinematch-peer': peerStamp(address) });

const fake = (parts: object = {}) => ({ catalogVersion: 'v', sourceInMemory: true, source: {}, modelState: () => 'unavailable', ...parts }) as unknown as Runtime;
const serve = (rt: Runtime) => vi.mocked(getRuntime).mockResolvedValue(rt);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  testOver = false;
  serve(fake());
  resetGuards();
});
afterEach(async () => {
  // The maintenance gate counts the calls of the whole file, so none may stay open.
  testOver = true;
  for (const end of allEnds.splice(0)) end();
  if (vi.isFakeTimers()) await pass(30_000);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  resetGuards();
});

function open() {
  vi.stubEnv('PUBLIC_API', 'open');
  vi.stubEnv('PUBLIC_API_TRUST_PROXY', '0');
  resetGuards();
}

describe('the engine slot', () => {
  it('runs one call, keeps four waiting in order and refuses the sixth', async () => {
    const { answer, ends } = held();
    const POST = route(answer);
    const states = track(Array.from({ length: 6 }, () => POST(post({}))));
    await pass(1);
    expect(ends).toHaveLength(1);
    expect(states).toEqual([null, null, null, null, null, 503]);
    for (let i = 0; i < 5; i++) {
      ends[i]!();
      await pass(100);
      expect(states.slice(0, i + 1)).toEqual(Array(i + 1).fill(200));
    }
    const refused = await Array.from({ length: 6 }, () => POST(post({})))[5]!;
    expect(refused.headers.get('retry-after')).toBe('5');
    expect((await refused.json()).error.code).toBe('busy');
  });

  it('refuses a call that waited 10 seconds', async () => {
    const { answer, ends } = held();
    const POST = route(answer);
    const states = track([POST(post({})), POST(post({}))]);
    await pass(9_900);
    expect(states).toEqual([null, null]);
    await pass(200);
    expect(states).toEqual([null, 503]);
    expect(ends).toHaveLength(1);
  });

  it('is free again after a handler that throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await route(() => Promise.reject(new RangeError('select secret from /a/path')))(post({}));
    expect(await res.json()).toEqual({ error: { code: 'server_error', message: 'The server could not answer this request.' } });
    expect(error.mock.calls).toEqual([['[cinematch] public stub 500 RangeError']]);
    error.mockRestore();
    expect((await route(async () => ok())(post({}))).status).toBe(200);
  });

  it('drops a caller that hangs up while it waits', async () => {
    const { answer, ends } = held();
    const POST = route(answer);
    const gone = new AbortController();
    const states = track([POST(post({})), POST(new Request(post({}), { signal: gone.signal })), POST(post({}))]);
    await pass(1);
    gone.abort();
    await pass(1);
    expect(states).toEqual([null, 503, null]);
    ends[0]!();
    await pass(10);
    expect(ends).toHaveLength(2);
  });

  it('stays closed after a call for as long as the call worked, less the rests it took', async () => {
    const started: number[] = [];
    const POST = route(async (rt) => {
      started.push(performance.now());
      await rt.searchIndex();
      return ok();
    });
    serve(fake({ searchIndex: () => wait(300) }));
    const states = track([POST(post({})), POST(post({}))]);
    await pass(310);
    expect(states).toEqual([200, null]);
    await pass(250);
    expect(started).toHaveLength(1);
    await pass(60);
    expect(started[1]! - started[0]!).toBeCloseTo(600, -1);
  });

  it('gives one address one running and one waiting call in open mode, and five in local mode', async () => {
    const calls = async (addresses: string[]) => {
      const { answer } = held();
      const POST = route(answer);
      const states = track(addresses.map((a) => POST(post({}, from(a)))));
      await pass(1);
      return states;
    };
    open();
    expect(await calls(['192.0.2.1', '192.0.2.1', '192.0.2.1', '192.0.2.2'])).toEqual([null, null, 503, null]);
    vi.unstubAllEnvs();
    resetGuards();
    expect(await calls(Array(5).fill('127.0.0.1'))).toEqual(Array(5).fill(null));
  });
});

describe('the lookup slot', () => {
  it('runs two calls, keeps 20 waiting for 5 seconds, and does not wait for the engine', async () => {
    const engine = held();
    const lookup = held();
    const engineCall = track([route(engine.answer)(post({}))]);
    const POST = route(lookup.answer, 'lookup');
    const states = track(Array.from({ length: 23 }, () => POST(post({}))));
    await pass(1);
    expect(engine.ends).toHaveLength(1);
    expect(lookup.ends).toHaveLength(2);
    expect(states.filter((s) => s === 503)).toHaveLength(1);
    expect(states[22]).toBe(503);
    await pass(5_000);
    expect(states).toEqual([null, null, ...Array(21).fill(503)]);
    expect(engineCall).toEqual([null]);
  });

  it('runs one call per address in open mode while the other place is free for others', async () => {
    open();
    const { answer, ends } = held();
    const POST = route(answer, 'lookup');
    const states = track(['192.0.2.1', '192.0.2.1', '192.0.2.1', '192.0.2.2'].map((a) => POST(post({}, from(a)))));
    await pass(1);
    expect(states).toEqual([null, null, 503, null]);
    expect(ends).toHaveLength(2);
  });
});

/** The route code as another bundle loads it: its own modules, the same process. */
async function loadedApart() {
  vi.resetModules();
  const { publicRoute: apart } = await import('../route.ts');
  const { recommend } = await import('../recommend.ts');
  return { stub: (answer: Answer) => apart('POST', { name: 'stub', slot: 'engine', request: anyBody, answer }).POST, recommend: apart('POST', recommend).POST };
}

it('shares the slots and the limit between route modules loaded apart', async () => {
  const { answer } = held();
  const [one, two] = [(await loadedApart()).stub(answer), (await loadedApart()).stub(answer)];
  const states = track([one, two, one, two, one, two].map((POST) => POST(post({}))));
  await pass(1);
  expect(states).toEqual([null, null, null, null, null, 503]);
  vi.stubEnv('PUBLIC_API_RATE_PER_MIN', '1');
  resetGuards();
  void one(post({}));
  expect((await two(post({}))).status).toBe(429);
});

describe('a call that must stop', () => {
  /** Two queries at once, then two more: only the first pair may start. */
  const twoRounds: Answer = async (rt: PublicRuntime) => {
    await Promise.all([rt.searchIndex(), rt.source.films([])]);
    await rt.searchIndex();
    return ok();
  };
  const slow = (searchMs: number, filmsMs: number) => {
    const searchIndex = vi.fn(() => wait(searchMs));
    return { searchIndex, rt: fake({ searchIndex, source: { films: () => wait(filmsMs) } }) };
  };

  it('starts no query after 10 seconds, and answers 503', async () => {
    const { rt, searchIndex } = slow(10_500, 10);
    serve(rt);
    const states = track([route(twoRounds)(post({}))]);
    await pass(10_400);
    expect(states).toEqual([null]);
    await pass(200);
    expect(states).toEqual([503]);
    expect(searchIndex).toHaveBeenCalledTimes(1);
  });

  it('starts no query after the caller hung up, and frees the slot only when the last query ends', async () => {
    const { rt, searchIndex } = slow(100, 3_000);
    serve(rt);
    const gone = new AbortController();
    const next = held();
    const first = route(twoRounds)(new Request(post({}), { signal: gone.signal }));
    await pass(50);
    const states = track([first, route(next.answer)(post({}))]);
    gone.abort();
    await pass(2_900);
    expect(next.ends).toHaveLength(0);
    // The query ends at 3 s, and the database rests for as long.
    await pass(100 + 3_000);
    expect(states[0]).toBe(503);
    expect(next.ends).toHaveLength(1);
    expect(searchIndex).toHaveBeenCalledTimes(1);
  });

  it('waits for a query that still runs beside one that failed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    serve(fake({ searchIndex: () => Promise.reject(new Error('broken')), source: { films: () => wait(2_000) } }));
    const states = track([route(twoRounds)(post({}))]);
    await pass(1_900);
    expect(states).toEqual([null]);
    await pass(200);
    expect(states).toEqual([500]);
    error.mockRestore();
  });
});

it('answers 503 maintenance to a call that waited while a restore began, and the restore does not wait for the queue', async () => {
  const { answer, ends } = held();
  const POST = route(answer);
  const calls = [POST(post({})), POST(post({}))];
  await pass(1);
  let release!: () => void;
  const restore = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
  const swap = behindGate(restore);
  ends[0]!();
  await pass(100);
  expect(restore).toHaveBeenCalledTimes(1);
  const res = await calls[1]!;
  expect(res.status).toBe(503);
  expect(res.headers.get('retry-after')).toBe('5');
  expect((await res.json()).error.code).toBe('maintenance');
  expect(ends).toHaveLength(1);
  release();
  await swap;
});

it('tries a model that failed to load again only after a minute', async () => {
  const embedder = vi.fn(() => Promise.reject(new Error('no weights')));
  serve(fake({ embedder }));
  const POST = route(async (rt) => {
    await rt.embedder().catch(() => {});
    return ok();
  });
  for (const [ms, loads] of [[0, 1], [59_000, 1], [2_000, 2]] as const) {
    await pass(ms);
    await POST(post({}));
    expect(embedder).toHaveBeenCalledTimes(loads);
  }
});

describe('on the fixture catalogue', () => {
  let h: DbHandle;
  beforeEach(async () => {
    vi.useRealTimers();
    vi.stubEnv('CINEMATCH_TODAY', TODAY);
    h = await openCatalog();
  }, 120_000);
  afterEach(() => h.close());

  it('measures the scales of 20 loved films five at a time, with a rest after each query', async () => {
    serve(await runtimeOn(h));
    const queries = recordQueries(h);
    const rests = vi.spyOn(globalThis, 'setTimeout');
    const res = await send(['recommend', { mood: 'cozy', ageBand: 'adult', taste: { loved: fixtureCandidates.slice(0, 20).map((c) => c.id) } }]);
    expect(res.status).toBe(200);
    expect(queries.perQuery()).toEqual([5, 5, 5, 5, 1]);
    // One timer per rest, and one that keeps the slot closed after the call.
    expect(rests.mock.calls.length).toBeGreaterThanOrEqual(5);
    queries.stop();
    rests.mockRestore();
  });

  it('names a missing model in each route module, also in the one that did not open the catalogue', async () => {
    serve(await runtimeOn(h, { loadEmbedder: () => Promise.reject(new Error('no weights')) }));
    for (const { recommend } of [await loadedApart(), await loadedApart()]) {
      const res = await recommend(post({ text: 'a slow film about the sea' }));
      expect((await res.json()).error.code).toBe('model_unavailable');
    }
  });
});
