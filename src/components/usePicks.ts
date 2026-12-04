'use client';

import { useCallback, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { RecommendBody, RecommendResponse } from '../server/recommend-service.ts';
import { api, ApiError, isAbort } from './api-client.ts';
import { canAskMore, excludeFor, newChain, requestKey, withPage, withRejected, type Chain } from './pick-chain.ts';

export type RecommendRequestBody = Partial<RecommendBody>;

/** Picks give up after 30 s; a request that first loads the language model gets 90 s. */
const PICKS_LIMIT_MS = 30_000;
const MODEL_LIMIT_MS = 90_000;

export type PicksView =
  | { status: 'idle' }
  | { status: 'loading'; slowModel: boolean }
  /**
   * `request`: the body `data` answers, without `exclude`. `page`: 1 for the first five. `more`: a
   * next page can be asked for. `refreshing`: the cards stay on screen while the list is rebuilt.
   */
  | { status: 'done'; request: RecommendRequestBody; data: RecommendResponse; page: number; more: boolean; refreshing: boolean }
  | { status: 'error'; message: string };

/** What a reaction changes in the chain: "Not this" rejects a film, its Undo restores it. */
export type ChainChange = { reject?: string; restore?: string };

/** The last page asked for: its request, the chain so far, and its index in the chain. */
interface Asked {
  body: RecommendRequestBody;
  chain: Chain;
  index: number;
  more: boolean;
}

/**
 * One pick list: asks for picks and pages through them ("Five more"), keeps the last request, and
 * asks again after a reaction without blanking the cards. The same request again is the next page;
 * any other request starts a new chain. A newer request aborts an older one.
 */
export function usePicks() {
  const [view, setView] = useState<PicksView>({ status: 'idle' });
  const inFlight = useRef<AbortController | null>(null);
  const last = useRef<Asked | null>(null);

  const load = useCallback(async (body: RecommendRequestBody, chain: Chain, index: number, opts: { slowModel?: boolean; refresh?: boolean } = {}): Promise<boolean> => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    last.current = { body, chain, index, more: false };
    setView((v) => (opts.refresh && v.status === 'done' ? { ...v, refreshing: true } : { status: 'loading', slowModel: opts.slowModel === true }));
    const exclude = excludeFor(chain, index);
    try {
      const data = await api<RecommendResponse>('/api/v1/recommend', { method: 'POST', body: exclude.length ? { ...body, exclude } : body, signal: ctrl.signal, timeoutMs: opts.slowModel ? MODEL_LIMIT_MS : PICKS_LIMIT_MS });
      // An abort while the body was read can still resolve: a newer request owns the view.
      if (ctrl.signal.aborted) return false;
      const shown = withPage(chain, index, data.items.map((i) => i.film.id));
      const more = canAskMore(shown, data.items.length);
      last.current = { body, chain: shown, index, more };
      setView({ status: 'done', request: body, data, page: index + 1, more, refreshing: false });
      return true;
    } catch (err) {
      if (isAbort(err) || ctrl.signal.aborted) return false;
      setView({ status: 'error', message: err instanceof ApiError ? err.message : t.errors.generic });
      return false;
    }
  }, []);

  /** "Five more": the next page of the request on screen. */
  const more = useCallback(() => {
    const prev = last.current;
    return prev?.more ? load(prev.body, prev.chain, prev.chain.pages.length, { refresh: true }) : Promise.resolve(false);
  }, [load]);

  /** Asks for a request: the next page when it is the one on screen and more can come, else its first page. */
  const run = useCallback(
    (body: RecommendRequestBody, opts: { slowModel?: boolean } = {}): Promise<boolean> => {
      const key = requestKey(body);
      const prev = last.current?.chain.key === key ? last.current : null;
      return prev?.more ? more() : load(body, newChain(key, prev?.chain.rejected), 0, opts);
    },
    [load, more],
  );

  /** "Back to the first five": the request's first page again; rejected films stay out. */
  const restart = useCallback(() => {
    const prev = last.current;
    return prev ? load(prev.body, newChain(prev.chain.key, prev.chain.rejected), 0, { refresh: true }) : Promise.resolve(false);
  }, [load]);

  /** Asks for the last page again, keeping the cards on screen meanwhile; a reaction can reject or restore a film. */
  const refresh = useCallback(
    (change: ChainChange = {}) => {
      const prev = last.current;
      return prev ? load(prev.body, withRejected(prev.chain, change), prev.index, { refresh: true }) : Promise.resolve(false);
    },
    [load],
  );

  /** Drops the cards and any request in flight, for when the request they answered is gone. */
  const clear = useCallback(() => {
    inFlight.current?.abort();
    inFlight.current = null;
    last.current = null;
    setView({ status: 'idle' });
  }, []);

  return { view, run, more, restart, refresh, clear };
}
