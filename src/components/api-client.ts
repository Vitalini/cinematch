import { t } from '../i18n/index.ts';
import { onItsWay } from './fresh-page.ts';
import { lastDeletion } from './visitor.ts';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** With the code `no_profile`: whether the refused write carried the device cookie. */
    readonly cookie?: boolean,
  ) {
    super(message);
  }
}

/** A caller's abort. A time limit throws an `ApiError` with the code `timeout` instead. */
export const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

const MESSAGES: Record<string, string> = {
  model_unavailable: t.errors.model,
  invalid_json: t.errors.invalid,
  invalid_request: t.errors.invalid,
  unknown_film: t.errors.invalid,
  unknown_series: t.errors.invalid,
  network: t.errors.network,
};

export interface ApiInit {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Gives up after this many milliseconds with the code `timeout`. A caller's abort still throws an AbortError. */
  timeoutMs?: number;
}

/** The signal a call runs on: the caller's, or one that also aborts at the time limit. */
function deadline(signal: AbortSignal | undefined, ms: number | undefined) {
  if (ms === undefined) return { signal, timedOut: () => false, done: () => {} };
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, ms);
  const follow = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener('abort', follow, { once: true });
  return {
    signal: ctrl.signal,
    timedOut: () => timedOut,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', follow);
    },
  };
}

/** One request, with no repeat. An `ApiError` carries a dictionary message. */
async function send<T>(path: string, { method = 'GET', body: sent }: ApiInit, signal: AbortSignal | undefined): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: sent !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: sent !== undefined ? JSON.stringify(sent) : undefined,
      signal,
    });
  } catch (err) {
    if (isAbort(err)) throw err;
    throw new ApiError('network', t.errors.network);
  }
  const body = (await res.json().catch(() => null)) as { error?: { code?: string; cookie?: boolean } } | null;
  if (!res.ok) {
    const code = body?.error?.code ?? 'server_error';
    throw new ApiError(code, MESSAGES[code] ?? t.errors.generic, body?.error?.cookie);
  }
  return body as T;
}

/** Runs `run` on the caller's signal and the time limit; at the limit it throws the code `timeout`, whatever `run` did. */
async function within<T>(signal: AbortSignal | undefined, ms: number | undefined, run: (signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
  const limit = deadline(signal, ms);
  const timeout = () => new ApiError('timeout', t.errors.timeout);
  try {
    const value = await run(limit.signal);
    if (limit.timedOut()) throw timeout();
    return value;
  } catch (err) {
    throw limit.timedOut() ? timeout() : err;
  } finally {
    limit.done();
  }
}

/** The longest a profile start may take, with the wait for the other tabs. */
const START_LIMIT_MS = 10_000;
/** The start that runs now: every refused save of this page waits for the same one. */
let starting: Promise<unknown> | null = null;
/** How many starts have ended well on this page. */
let started = 0;
/** The server answered a start, and the cookie did not come back: until a reload no save asks for another profile. */
let blocked = false;

// A page restored from the back-forward cache keeps its memory, and the person may have allowed cookies meanwhile.
if (typeof window !== 'undefined')
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) blocked = false;
  });

const cookieBlocked = () => new ApiError('cookie_blocked', t.actions.cookieBlocked);
const refusedForNoProfile = (err: unknown): err is ApiError => err instanceof ApiError && err.code === 'no_profile';

/** Whether this browser keeps a cookie at all. Each check has a name of its own, so two tabs do not remove each other's. */
function keepsCookies(): boolean {
  const name = `cm_check_${Math.random().toString(36).slice(2)}`;
  try {
    document.cookie = `${name}=1; Max-Age=60; Path=/; SameSite=Lax`;
    const kept = document.cookie.includes(`${name}=1`);
    document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
    return kept;
  } catch {
    return false;
  }
}

/**
 * Runs a change of the device cookie while no other tab of this browser runs one. Without Web Locks
 * (an address that is not secure) it just runs: two tabs that save first at the same moment can then
 * start two profiles, and the later cookie wins.
 */
export function inProfileLock<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (typeof navigator === 'undefined' || !navigator.locks) return run();
  return navigator.locks.request('cinematch.profile', { signal }, run) as Promise<T>;
}

/** Ends a save whose tap came before a deletion: `deletion` is what `lastDeletion` gave at the tap. */
export function assertNotDeletedSince(deletion: string | null): void {
  if (lastDeletion() !== deletion) throw new ApiError('no_profile', t.errors.generic);
}

/** Settles with `promise`, or rejects when `signal` aborts; the promise itself runs on for its other callers. */
function waitFor(promise: Promise<unknown>, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const leave = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
    if (signal?.aborted) leave();
    signal?.addEventListener('abort', leave, { once: true });
    promise.then(() => resolve(), reject).finally(() => signal?.removeEventListener('abort', leave));
  });
}

/**
 * Starts the profile of this browser, once for all saves that wait for it. The server keeps a profile that
 * exists. `check` throws when the save must start none; it runs after the wait for the other tabs.
 */
async function ensureProfile(signal: AbortSignal | undefined, check: () => void): Promise<void> {
  if (blocked || !keepsCookies()) throw cookieBlocked();
  const start = (limit: AbortSignal | undefined) =>
    inProfileLock(async () => {
      check();
      await send('/api/v1/session', { method: 'POST', body: {} }, limit);
    }, limit);
  starting ??= within(undefined, START_LIMIT_MS, start)
    .then(() => void started++)
    .finally(() => {
      starting = null;
    });
  await waitFor(starting, signal);
}

/**
 * Calls the CineMatch API and throws an `ApiError` with a dictionary message on failure. A write that
 * the server refuses because this browser has no profile starts one and is sent once more. A write made
 * before the person deleted the profile fails instead, at each step: it must not bring a profile back.
 * Nothing else is repeated: after a lost answer the write may have been saved. A full page load waits
 * for the writes on their way; a request for picks is none.
 */
export function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const deletion = lastDeletion();
  const before = started;
  const answer = within(init.signal, init.timeoutMs, async (signal) => {
    try {
      return await send<T>(path, init, signal);
    } catch (err) {
      if (!refusedForNoProfile(err)) throw err;
    }
    const check = () => assertNotDeletedSince(deletion);
    check();
    // A start that ended while this write was on its way serves it too.
    if (started === before) await ensureProfile(signal, check);
    check();
    try {
      return await send<T>(path, init, signal);
    } catch (err) {
      if (!refusedForNoProfile(err) || err.cookie !== false) throw err;
      blocked = true;
      throw cookieBlocked();
    }
  });
  return (init.method ?? 'GET') === 'GET' || path.startsWith('/api/v1/recommend') ? answer : onItsWay(answer);
}

/** Whether a failed write may have been stored all the same. Takes the errors of the Admin client too. */
export const mayBeStored = (err: unknown): boolean => ['network', 'server_error', 'timeout'].includes((err as { code?: string }).code ?? '');

/** The line a failed save shows, as its key in `t.actions`. */
export type SaveFailure = 'failed' | 'cookieBlocked';
export const saveFailure = (err: unknown): SaveFailure => (err instanceof ApiError && err.code === 'cookie_blocked' ? 'cookieBlocked' : 'failed');
