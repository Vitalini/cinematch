import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/index.ts';
import { api, ApiError, isAbort } from '../api-client.ts';
import { LoadError, loadErrorText } from '../LoadState.tsx';
import { PickList } from '../PickList.tsx';
import { StatsView } from '../Stats.tsx';

/** A server that never answers: like fetch, the request ends only when its signal aborts, at once if it already has. */
const silent = vi.fn(
  (_path: string, init?: RequestInit) =>
    new Promise<Response>((_, reject) => {
      const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
      if (init?.signal?.aborted) abort();
      else init?.signal?.addEventListener('abort', abort);
    }),
);

/** Where a pending promise ends up, read after the timers moved. */
const settle = <T,>(p: Promise<T>) => {
  const out: { value?: T; error?: unknown; done: boolean } = { done: false };
  p.then(
    (value) => Object.assign(out, { value, done: true }),
    (error) => Object.assign(out, { error, done: true }),
  );
  return out;
};

describe('api() with a time limit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', silent);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gives up at the limit with the timeout code and copy, not before', async () => {
    const out = settle(api('/api/v1/recommend', { timeoutMs: 30_000 }));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(out.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(out.error).toBeInstanceOf(ApiError);
    expect((out.error as ApiError).code).toBe('timeout');
    expect((out.error as ApiError).message).toBe(t.errors.timeout);
    expect(isAbort(out.error)).toBe(false);
  });

  it('still reads a caller abort as an abort, and leaves no timer behind', async () => {
    const ctrl = new AbortController();
    const out = settle(api('/api/v1/recommend', { signal: ctrl.signal, timeoutMs: 30_000 }));
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(isAbort(out.error)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('honours a signal that was aborted before the call', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const out = settle(api('/api/v1/profile', { signal: ctrl.signal, timeoutMs: 10_000 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(isAbort(out.error)).toBe(true);
  });

  it('sets no timer without a limit', async () => {
    const ctrl = new AbortController();
    const out = settle(api('/api/v1/profile', { signal: ctrl.signal }));
    expect(vi.getTimerCount()).toBe(0);
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(isAbort(out.error)).toBe(true);
  });

  it('clears its timer once the answer is in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"ok":true}', { status: 200 })));
    await expect(api('/api/v1/profile', { timeoutMs: 10_000 })).resolves.toEqual({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the error views', () => {
  it('say the timeout line for a timeout and their own line otherwise', () => {
    expect(loadErrorText(new ApiError('timeout', t.errors.timeout), t.lists.error)).toBe(t.errors.timeout);
    expect(loadErrorText(new ApiError('server_error', t.errors.generic), t.lists.error)).toBe(t.lists.error);
    expect(loadErrorText(new Error('x'), t.stats.error)).toBe(t.stats.error);
  });

  it('render the timeout copy with Try again on the lists and Stats', () => {
    const lists = renderToStaticMarkup(createElement(LoadError, { testId: 'lists-error', message: t.errors.timeout, onRetry: () => {} }));
    expect(lists).toContain('role="alert"');
    expect(lists).toContain('data-testid="lists-error"');
    expect(lists).toContain(t.errors.timeout);
    expect(lists).toMatch(new RegExp(`<button[^>]*>${t.tonight.retry}</button>`));
    const stats = renderToStaticMarkup(createElement(StatsView, { load: { status: 'error', message: t.errors.timeout }, onRetry: () => {} }));
    expect(stats).toContain('data-testid="stats-error"');
    expect(stats).toContain(t.errors.timeout);
    expect(stats).toContain(t.tonight.retry);
  });

  it('render the timeout copy with Try again on the picks', () => {
    const html = renderToStaticMarkup(createElement(PickList, { view: { status: 'error', message: t.errors.timeout }, idle: '', onRefresh: async () => true, onMore: async () => true, onRestart: async () => true, onReplace: async () => null, onRestore: () => false }));
    expect(html).toMatch(/<div[^>]*role="alert"[^>]*data-testid="picks-error"/);
    expect(html).toContain(t.tonight.errorTitle);
    expect(html).toContain(t.errors.timeout);
    expect(html).toMatch(new RegExp(`<button[^>]*>${t.tonight.retry}</button>`));
  });

  it('show no still-loading line on the first paint', () => {
    const html = renderToStaticMarkup(createElement(PickList, { view: { status: 'loading', slowModel: false }, idle: '', onRefresh: async () => true, onMore: async () => true, onRestart: async () => true, onReplace: async () => null, onRestore: () => false }));
    expect(html).toContain(t.tonight.loading);
    expect(html).not.toContain('state-slow');
  });
});
