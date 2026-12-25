import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/index.ts';

type Client = typeof import('../api-client.ts');

const SAVE = '/api/v1/reactions';
const START = '/api/v1/session';
const refused = (cookie: boolean) => Response.json({ error: { code: 'no_profile', message: 'x', cookie } }, { status: 409 });
const failure = (status: number, code: string) => Response.json({ error: { code, message: 'x' } }, { status });

/** A browser: its cookies, its page events and the locks of its tabs. */
function browser({ cookies = true, locks = true } = {}) {
  let jar = '';
  const listeners = new Map<string, (e: unknown) => void>();
  vi.stubGlobal('window', { location: { pathname: '/' }, addEventListener: (name: string, run: (e: unknown) => void) => listeners.set(name, run) });
  vi.stubGlobal('document', {
    get cookie() {
      return jar;
    },
    set cookie(value: string) {
      if (cookies) jar = value.includes('Max-Age=0') ? '' : value.split(';')[0]!;
    },
  });
  let tail: Promise<unknown> = Promise.resolve();
  const request = (_: string, options: { signal?: AbortSignal }, run: () => Promise<unknown>) => {
    const mine = tail.then(() => {
      options.signal?.throwIfAborted();
      return run();
    });
    tail = mine.catch(() => {});
    return mine;
  };
  vi.stubGlobal('navigator', locks ? { locks: { request } } : {});
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  return { jar: () => jar, allowCookies: () => (cookies = true), restore: (persisted: boolean) => listeners.get('pageshow')!({ persisted }) };
}

/** A server with one device cookie, which a request carries as it was when it left; a test replaces `answer` to break one route. */
function server() {
  const state = { calls: [] as string[], profile: false, profiles: 0, saved: [] as string[], answer: undefined as ((path: string) => Response | Promise<Response> | undefined) | undefined };
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    state.calls.push(path);
    const sentWith = state.profile;
    await new Promise((r) => setTimeout(r, 1));
    init?.signal?.throwIfAborted();
    const own = state.answer?.(path);
    if (own) return own;
    if (path === START) {
      const started = !sentWith;
      state.profile = true;
      if (started) state.profiles += 1;
      return Response.json({ started });
    }
    if (!sentWith) return refused(false);
    state.saved.push((JSON.parse(String(init?.body)) as { filmId: string }).filmId);
    return Response.json({ marked: state.saved.length });
  });
  return { state, count: (path: string) => state.calls.filter((c) => c === path).length };
}

/** A page of its own: the module keeps the start and the blocked cookie in memory. */
async function page(): Promise<Client> {
  vi.resetModules();
  return import('../api-client.ts');
}
const save = (client: Client, id: string, init: { signal?: AbortSignal; timeoutMs?: number } = {}) => client.api<unknown>(SAVE, { method: 'POST', body: { filmId: id }, ...init });
const outcome = (p: Promise<unknown>) => p.then(() => 'saved', (err: Error & { code?: unknown }) => (typeof err.code === 'string' ? err.code : err.name));

let web: ReturnType<typeof browser>;
beforeEach(() => {
  web = browser();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the first save of a browser', () => {
  it('starts one profile for eight saves at once and sends each save once more', async () => {
    const srv = server();
    const client = await page();
    const ids = Array.from({ length: 8 }, (_, i) => `Q${i}`);
    await Promise.all(ids.map((id) => save(client, id)));
    expect(srv.count(START)).toBe(1);
    expect(srv.count(SAVE)).toBe(16);
    expect([...srv.state.saved].sort()).toEqual(ids);
    expect(web.jar()).toBe('');
  });

  it('starts one profile for two tabs that save at the same moment', async () => {
    const srv = server();
    const [a, b] = [await page(), await page()];
    await Promise.all([save(a, 'Q1'), save(b, 'Q2')]);
    // Each tab asks in its turn, and the server keeps the profile of the first.
    expect(srv.state.profiles).toBe(1);
    expect([...srv.state.saved].sort()).toEqual(['Q1', 'Q2']);
  });

  it('works without Web Locks', async () => {
    browser({ locks: false });
    const srv = server();
    const client = await page();
    expect(await outcome(save(client, 'Q1'))).toBe('saved');
    expect(srv.state.profiles).toBe(1);
  });

  it('starts another profile after a delete, and only one', async () => {
    const srv = server();
    const client = await page();
    await save(client, 'Q1');
    srv.state.profile = false;
    await Promise.all([save(client, 'Q2'), save(client, 'Q3')]);
    expect(srv.state.profiles).toBe(2);
    expect(srv.count(START)).toBe(2);
  });

  it('starts no other profile for a save that was on its way while the first start ended', async () => {
    const srv = server();
    let answer!: (r: Response) => void;
    srv.state.answer = (path) => (path === SAVE && srv.count(SAVE) === 1 ? new Promise<Response>((r) => (answer = r)) : undefined);
    const client = await page();
    const late = outcome(save(client, 'Q1'));
    await vi.waitFor(() => expect(answer).toBeDefined());
    expect(await outcome(save(client, 'Q2'))).toBe('saved');
    answer(refused(false));
    expect(await late).toBe('saved');
    expect(srv.count(START)).toBe(1);
  });

  it('starts no profile for a save that was on its way when the profile was deleted; a tap after it does', async () => {
    const srv = server();
    srv.state.answer = (path) => (path === SAVE ? refused(true) : undefined);
    const client = await page();
    const { noteDeletion } = await import('../visitor.ts');
    const early = save(client, 'Q1').catch((e: unknown) => e);
    noteDeletion();
    expect(client.saveFailure(await early)).toBe('failed');
    expect(srv.state.calls).toEqual([SAVE]);
    srv.state.answer = undefined;
    expect(await outcome(save(client, 'Q2'))).toBe('saved');
    expect(srv.state.profiles).toBe(1);
  });

  it('starts no profile for a save that waited for the other tabs while the profile was deleted', async () => {
    const srv = server();
    const client = await page();
    const { noteDeletion } = await import('../visitor.ts');
    let leave!: () => void;
    const other = client.inProfileLock(() => new Promise<void>((r) => (leave = r)));
    const waiting = outcome(save(client, 'Q1'));
    await new Promise((r) => setTimeout(r, 20));
    noteDeletion();
    leave();
    await other;
    expect(await waiting).toBe('no_profile');
    expect(srv.state.calls).toEqual([SAVE]);
  });

  it('does not send a save again when the profile was deleted before the start answered', async () => {
    const srv = server();
    let answer!: (r: Response) => void;
    srv.state.answer = (path) => (path === START ? new Promise<Response>((r) => (answer = r)) : undefined);
    const client = await page();
    const { noteDeletion } = await import('../visitor.ts');
    const late = outcome(save(client, 'Q1'));
    await vi.waitFor(() => expect(answer).toBeDefined());
    noteDeletion();
    // Another tab started the next profile meanwhile.
    srv.state.profile = true;
    answer(Response.json({ started: true }));
    expect(await late).toBe('no_profile');
    expect(srv.state.saved).toEqual([]);
  });
});

describe('a save that stays refused', () => {
  it('fails as usual when the cookie came back, and the next save starts again', async () => {
    const srv = server();
    srv.state.answer = (path) => (path === SAVE ? refused(true) : undefined);
    const client = await page();
    const err = await save(client, 'Q1').catch((e: unknown) => e);
    expect(client.saveFailure(err)).toBe('failed');
    expect(srv.state.calls).toEqual([SAVE, START, SAVE]);
    srv.state.answer = undefined;
    srv.state.profile = false;
    expect(await outcome(save(client, 'Q1'))).toBe('saved');
  });

  it('names the cookie when none came back, and asks for no other profile until the page is restored', async () => {
    const srv = server();
    srv.state.answer = (path) => (path === SAVE ? refused(false) : undefined);
    const client = await page();
    const err = await save(client, 'Q1').catch((e: unknown) => e);
    expect(client.saveFailure(err)).toBe('cookieBlocked');
    expect((err as Error).message).toBe(t.actions.cookieBlocked);
    expect(await outcome(save(client, 'Q2'))).toBe('cookie_blocked');
    expect(srv.count(START)).toBe(1);
    web.restore(false);
    expect(await outcome(save(client, 'Q3'))).toBe('cookie_blocked');
    expect(srv.count(START)).toBe(1);
    web.restore(true);
    srv.state.answer = undefined;
    expect(await outcome(save(client, 'Q4'))).toBe('saved');
  });

  it('asks for no profile while the browser keeps no cookie, and for one as soon as it does', async () => {
    web = browser({ cookies: false });
    const srv = server();
    const client = await page();
    expect(await outcome(save(client, 'Q1'))).toBe('cookie_blocked');
    expect(srv.state.calls).toEqual([SAVE]);
    web.allowCookies();
    expect(await outcome(save(client, 'Q1'))).toBe('saved');
  });
});

describe('what is not repeated', () => {
  it.each([
    ['a 500', () => failure(500, 'server_error'), 'server_error'],
    ['a 503', () => failure(503, 'model_unavailable'), 'model_unavailable'],
    ['a lost connection', () => Promise.reject(new TypeError('Failed to fetch')), 'network'],
  ])('%s', async (_, answer, code) => {
    const srv = server();
    srv.state.answer = answer;
    const client = await page();
    expect(await outcome(save(client, 'Q1'))).toBe(code);
    expect(srv.state.calls).toEqual([SAVE]);
  });

  it('a failed start fails its saves, and the next save tries again', async () => {
    const srv = server();
    srv.state.answer = (path) => (path === START ? failure(500, 'server_error') : undefined);
    const client = await page();
    expect(await Promise.all([outcome(save(client, 'Q1')), outcome(save(client, 'Q2'))])).toEqual(['server_error', 'server_error']);
    expect(srv.state.calls).toEqual([SAVE, SAVE, START]);
    srv.state.answer = undefined;
    expect(await outcome(save(client, 'Q1'))).toBe('saved');
  });
});

describe('limits and aborts while a profile starts', () => {
  /** A start that answers only when the test says so. */
  function slowStart(srv: ReturnType<typeof server>) {
    let answer!: () => void;
    const wait = new Promise<void>((r) => (answer = r));
    let asked = false;
    srv.state.answer = (path) => {
      if (path !== START || asked) return undefined;
      asked = true;
      return wait.then(() => {
        srv.state.profile = true;
        srv.state.profiles += 1;
        return Response.json({ started: true });
      });
    };
    return answer;
  }

  it('lets one caller leave and the others save', async () => {
    const srv = server();
    const answer = slowStart(srv);
    const client = await page();
    const ctrl = new AbortController();
    const left = outcome(save(client, 'Q1', { signal: ctrl.signal }));
    const stays = outcome(save(client, 'Q2'));
    await vi.waitFor(() => expect(srv.count(START)).toBe(1));
    ctrl.abort();
    expect(await left).toBe('AbortError');
    answer();
    expect(await stays).toBe('saved');
    expect(srv.state.saved).toEqual(['Q2']);
    expect(srv.count(START)).toBe(1);
  });

  it('counts the start in the time limit of the save', async () => {
    const srv = server();
    const answer = slowStart(srv);
    const client = await page();
    expect(await outcome(save(client, 'Q1', { timeoutMs: 40 }))).toBe('timeout');
    expect(srv.state.saved).toEqual([]);
    answer();
  });

  it('gives a start up after ten seconds, so a save without a limit ends too', async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
      calls.push(path);
      if (path === SAVE) return Promise.resolve(refused(false));
      return new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))));
    });
    const client = await page();
    const out = outcome(save(client, 'Q1'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await out).toBe('timeout');
    expect(calls).toEqual([SAVE, START]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
