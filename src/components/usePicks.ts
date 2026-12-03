'use client';

import { useCallback, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { RecommendBody, RecommendResponse } from '../server/recommend-service.ts';
import { api, ApiError, isAbort } from './api-client.ts';

export type RecommendRequestBody = Partial<RecommendBody>;

export type PicksView =
  | { status: 'idle' }
  | { status: 'loading'; slowModel: boolean }
  /** `request`: the body `data` answers. `refreshing`: the cards stay on screen while a reaction rebuilds them. */
  | { status: 'done'; request: RecommendRequestBody; data: RecommendResponse; refreshing: boolean }
  | { status: 'error'; message: string };

/**
 * One pick list: asks for picks, keeps the last request, and asks again after a reaction
 * without blanking the cards. A newer request aborts an older one.
 */
export function usePicks() {
  const [view, setView] = useState<PicksView>({ status: 'idle' });
  const inFlight = useRef<AbortController | null>(null);
  const last = useRef<RecommendRequestBody | null>(null);

  const run = useCallback(async (body: RecommendRequestBody, opts: { slowModel?: boolean; refresh?: boolean } = {}): Promise<boolean> => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    last.current = body;
    setView((v) => (opts.refresh && v.status === 'done' ? { ...v, refreshing: true } : { status: 'loading', slowModel: opts.slowModel === true }));
    try {
      const data = await api<RecommendResponse>('/api/v1/recommend', { method: 'POST', body, signal: ctrl.signal });
      setView({ status: 'done', request: body, data, refreshing: false });
      return true;
    } catch (err) {
      if (isAbort(err)) return false;
      setView({ status: 'error', message: err instanceof ApiError ? err.message : t.errors.generic });
      return false;
    }
  }, []);

  /** Asks for the last request again, keeping the cards on screen meanwhile. */
  const refresh = useCallback(() => (last.current ? run(last.current, { refresh: true }) : Promise.resolve(false)), [run]);

  /** Drops the cards and any request in flight, for when the request they answered is gone. */
  const clear = useCallback(() => {
    inFlight.current?.abort();
    inFlight.current = null;
    last.current = null;
    setView({ status: 'idle' });
  }, []);

  return { view, run, refresh, clear };
}
