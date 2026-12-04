'use client';

import { useCallback, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { Pick, RecommendBody, RecommendResponse } from '../server/recommend-service.ts';
import { api, ApiError, isAbort } from './api-client.ts';
import { canAskMore, capExclude, excludeFor, newChain, PICKS_K, replacementOf, requestKey, restoredItems, withPage, withRejected, type Chain } from './pick-chain.ts';
import { askForMood, noteShown, sessionIds, sessionMood } from './session-picks.ts';

export type RecommendRequestBody = Partial<RecommendBody>;

/** Picks give up after 30 s; a request that first loads the language model gets 90 s. */
const PICKS_LIMIT_MS = 30_000;
const MODEL_LIMIT_MS = 90_000;

/** A card on the page, with the request that brought it: a replaced card comes from a later answer. */
export type ShownItem = Pick & { requestId: string };

export type PicksView =
  | { status: 'idle' }
  | { status: 'loading'; slowModel: boolean }
  /**
   * `request`: the body `data` answers, without `exclude`. `items`: the cards on the page, which a
   * replacement changes in place. `page`: 1 for the first five. `more`: a next page can be asked
   * for. `refreshing`: the cards stay on screen while the list is rebuilt. `replacing`: the film
   * whose card is being replaced. `noReplacement`: the slot of a rejected card that left with no
   * film to take its place. `placed`: the films put on the page in place (a replacement, an undone
   * one), which the status line names instead of the list.
   */
  | {
      status: 'done';
      request: RecommendRequestBody;
      data: RecommendResponse;
      items: ShownItem[];
      page: number;
      more: boolean;
      refreshing: boolean;
      replacing?: string | null;
      noReplacement?: number | null;
      placed?: readonly string[];
    }
  | { status: 'error'; message: string };

/** A reaction that takes a card off the page and asks for a film to take its place. */
export type ReplaceKind = 'not_this' | 'hide';

/**
 * How a replacement ended. `next`: the film in the slot now, or null when the card left with no
 * replacement. `failed`: the card left because the request failed. Undo passes it back to `restore`.
 */
export type Replaced = { old: ShownItem; slot: number; kind: ReplaceKind; key: string; index: number } & ({ next: ShownItem | null; failed?: false } | { next: null; failed: true });

/** The last page asked for: its request, the chain so far, its index in the chain and its cards. */
interface Asked {
  body: RecommendRequestBody;
  chain: Chain;
  index: number;
  more: boolean;
  items: ShownItem[];
}

const shownItems = (data: RecommendResponse): ShownItem[] => data.items.map((i) => ({ ...i, requestId: data.requestId }));

const ask = (body: RecommendRequestBody, exclude: readonly string[], signal: AbortSignal, slowModel = false) =>
  api<RecommendResponse>('/api/v1/recommend', { method: 'POST', body: exclude.length ? { ...body, exclude } : body, signal, timeoutMs: slowModel ? MODEL_LIMIT_MS : PICKS_LIMIT_MS });

/**
 * One pick list: asks for picks and pages through them ("Five more"), keeps the last request, and
 * replaces one card in place after "Not this" or "Hide". The same request again is the next page;
 * any other request starts a new chain. A newer request aborts an older one. A mood request also
 * leaves out the films other moods showed in this visit (`session-picks.ts`).
 */
export function usePicks() {
  const [view, setView] = useState<PicksView>({ status: 'idle' });
  const inFlight = useRef<AbortController | null>(null);
  const last = useRef<Asked | null>(null);

  const start = () => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    return ctrl;
  };
  /**
   * Puts a changed page on screen, `placed` the film put in a slot; a view that is no longer the
   * page keeps its state.
   */
  const show = (next: Asked, extra: { replacing?: string | null; noReplacement?: number | null }, placed?: string) => {
    last.current = next;
    setView((v) => (v.status === 'done' ? { ...v, items: next.items, more: next.more, ...extra, ...(placed ? { placed: [...(v.placed ?? []), placed] } : {}) } : v));
  };

  const load = useCallback(async (body: RecommendRequestBody, chain: Chain, index: number, opts: { slowModel?: boolean; refresh?: boolean } = {}): Promise<boolean> => {
    const ctrl = start();
    last.current = { body, chain, index, more: false, items: [] };
    setView((v) => (opts.refresh && v.status === 'done' ? { ...v, refreshing: true } : { status: 'loading', slowModel: opts.slowModel === true }));
    const mood = sessionMood(body);
    const chainIds = excludeFor(chain, index);
    const send = (exclude: string[]) => ask(body, exclude, ctrl.signal, opts.slowModel);
    try {
      const data = mood ? await askForMood(chain.key, mood, index, chainIds, send) : await send(chainIds);
      // An abort while the body was read can still resolve: a newer request owns the view.
      if (ctrl.signal.aborted) return false;
      const items = shownItems(data);
      if (mood) noteShown(mood, items.map((i) => i.film.id));
      const shown = withPage(chain, index, items.map((i) => i.film.id));
      const more = canAskMore(shown, items.length);
      last.current = { body, chain: shown, index, more, items };
      setView({ status: 'done', request: body, data, items, page: index + 1, more, refreshing: false });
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

  /** Asks for the last page again, keeping the cards on screen meanwhile (Try again). */
  const refresh = useCallback(() => {
    const prev = last.current;
    return prev ? load(prev.body, prev.chain, prev.index, { refresh: true }) : Promise.resolve(false);
  }, [load]);

  /**
   * Replaces the card of `filmId` in its slot after a saved "Not this" or "Hide"; the other cards
   * stay. The same request is asked again with the page's `exclude` ("Not this" also leaves the
   * film out); its first film not on the page takes the slot. When none is new and the answer was
   * full, it is asked once more without the films on the page. With no film the card leaves.
   * Resolves null when a newer request took over.
   */
  const replace = useCallback(async (filmId: string, kind: ReplaceKind): Promise<Replaced | null> => {
    const prev = last.current;
    const slot = prev ? prev.items.findIndex((i) => i.film.id === filmId) : -1;
    if (!prev || slot < 0) return null;
    const ctrl = start();
    const chain = kind === 'not_this' ? withRejected(prev.chain, { reject: filmId }) : prev.chain;
    const base = { old: prev.items[slot]!, slot, kind, key: chain.key, index: prev.index };
    show({ ...prev, chain }, { replacing: filmId });
    const onPage = prev.items.map((i) => i.film.id);
    let found: ShownItem | null = null;
    let failed = false;
    // A mood request leaves out what other moods showed in this visit, as its pages do.
    const mood = sessionMood(prev.body);
    const chainIds = excludeFor(chain, prev.index);
    const session = mood ? sessionIds(chain.key, mood, chainIds) : [];
    try {
      const answer = await ask(prev.body, capExclude(chainIds, session), ctrl.signal);
      let next = replacementOf(shownItems(answer), onPage);
      if (!next && answer.items.length >= PICKS_K) next = replacementOf(shownItems(await ask(prev.body, capExclude([...chainIds, ...onPage], session), ctrl.signal)), onPage);
      found = next;
    } catch (err) {
      if (isAbort(err)) return null;
      failed = true;
    }
    if (ctrl.signal.aborted) return null;
    if (found && mood) noteShown(mood, [found.film.id]);
    const cur = last.current!;
    const at = cur.items.findIndex((i) => i.film.id === filmId);
    const items = found ? cur.items.map((i) => (i.film.id === filmId ? found : i)) : cur.items.filter((i) => i.film.id !== filmId);
    const shown = found ? withPage(cur.chain, cur.index, [found.film.id]) : cur.chain;
    const noReplacement = found || failed ? null : at >= 0 ? at : slot;
    show({ ...cur, chain: shown, items, more: canAskMore(shown, items.length) }, { replacing: null, noReplacement }, found?.film.id);
    return failed ? { ...base, next: null, failed: true } : { ...base, next: found };
  }, []);

  /**
   * Undo of a replacement, once the reaction is removed: the film goes back to its slot and the
   * film that took it leaves, with no request. "Not this" lets the film back into later pages.
   * A page that has changed since keeps its cards, and a full page takes no sixth; a replacement
   * running for another card keeps running. True when the film is back on the page.
   */
  const restore = useCallback((r: Replaced): boolean => {
    const cur = last.current;
    if (!cur) return false;
    const chain = r.kind === 'not_this' ? withRejected(cur.chain, { restore: r.old.film.id }) : cur.chain;
    const restored = cur.chain.key === r.key && cur.index === r.index ? restoredItems(cur.items, r) : null;
    const items = restored ?? cur.items;
    show({ ...cur, chain, items, more: canAskMore(chain, items.length) }, restored ? { noReplacement: null } : {}, restored ? r.old.film.id : undefined);
    return restored != null;
  }, []);

  /** Drops the cards and any request in flight, for when the request they answered is gone. */
  const clear = useCallback(() => {
    inFlight.current?.abort();
    inFlight.current = null;
    last.current = null;
    setView({ status: 'idle' });
  }, []);

  return { view, run, more, restart, refresh, replace, restore, clear };
}
