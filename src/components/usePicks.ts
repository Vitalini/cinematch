'use client';

import { useCallback, useRef, useState } from 'react';
import type { Pick, RecommendBody, RecommendResponse } from '../server/recommend-service.ts';
import { api, isAbort } from './api-client.ts';
import { canAskMore, capExclude, excludeFor, heldLines, newChain, PICKS_K, replacementOf, requestKey, restoredItems, retryChain, withPage, withRejected, type Chain } from './pick-chain.ts';
import { askForMood, noteShown, sessionIds, sessionMood } from './session-picks.ts';

export type RecommendRequestBody = Partial<RecommendBody>;

/** Picks give up after 30 s; a request that first loads the language model gets 90 s. */
const PICKS_LIMIT_MS = 30_000;
const MODEL_LIMIT_MS = 90_000;

/** A card on the page, with the request that brought it: a replaced card comes from a later answer. */
export type ShownItem = Pick & { requestId: string | null };

export type PicksView =
  | { status: 'idle' }
  /** `kept`: the last good page, which comes back when this request fails. */
  | { status: 'loading'; slowModel: boolean; kept?: DoneView }
  | DoneView
  | { status: 'error' };

/**
 * `request`: the body `data` answers, without `exclude`. `items`: the cards on the page, which a
 * replacement changes in place. `page`: 1 for the first five. `more`: a next page can be asked
 * for. `refreshing`: the cards stay on screen while the list is rebuilt. `replacing`: the film
 * whose card is being replaced. `failed`: a later request failed and these cards are the last good
 * ones; "page" when it asked for another page of them.
 */
export interface DoneView {
  status: 'done';
  request: RecommendRequestBody;
  data: RecommendResponse;
  items: ShownItem[];
  page: number;
  more: boolean;
  refreshing: boolean;
  replacing?: string | null;
  failed?: 'request' | 'page';
}

/** A reaction that takes a card off the page and asks for a film to take its place. */
export type ReplaceKind = 'not_this' | 'hide';

/** A film took a card's slot; Undo passes this back to `restore`. */
export interface Swap {
  old: ShownItem;
  next: ShownItem;
  slot: number;
  kind: ReplaceKind;
  key: string;
  index: number;
}
/** How a replacement ended: a swap, or the old card still in place because no other film fits or the request failed. */
export type Replaced = Swap | 'no-film' | 'failed';

/**
 * The last page asked for: its request, the chain so far, its index in the chain, its cards and the cards
 * replaced on it. `behind`: it loaded under the open chooser, and nobody asked for it to be shown yet.
 */
interface Asked {
  body: RecommendRequestBody;
  chain: Chain;
  index: number;
  more: boolean;
  items: ShownItem[];
  swaps: readonly Swap[];
  behind?: boolean;
}
/** The arguments of a request, to repeat it as it was. */
type Load = [body: RecommendRequestBody, chain: Chain, index: number, opts?: { slowModel?: boolean; refresh?: boolean; behind?: boolean }];

/** The cards on screen, or the ones a loading request would give back. */
const keptOf = (v: PicksView): DoneView | undefined => (v.status === 'done' ? v : v.status === 'loading' ? v.kept : undefined);

const shownItems = (data: RecommendResponse): ShownItem[] => data.items.map((i) => ({ ...i, requestId: data.requestId }));

const ask = (body: RecommendRequestBody, exclude: readonly string[], signal: AbortSignal, slowModel = false) =>
  api<RecommendResponse>('/api/v1/recommend', { method: 'POST', body: exclude.length ? { ...body, exclude } : body, signal, timeoutMs: slowModel ? MODEL_LIMIT_MS : PICKS_LIMIT_MS });

/**
 * One pick list: asks for picks and pages through them ("Show five more"), keeps the last request, and
 * replaces one card in place after "Not this" or "Hide". A place in the pages belongs to one exact
 * request (`requestKey`): the same request again goes on after the films it showed, and a request that
 * differs in any field starts at its first page. A page that loaded `behind` the chooser showed nothing
 * yet, so other moods can still bring its films. A newer request aborts an older one. A mood request also leaves out the films other moods showed in this visit (`session-picks.ts`). A request that fails
 * gives the last good page back, and Try again repeats the failed one.
 */
export function usePicks() {
  const [view, setView] = useState<PicksView>({ status: 'idle' });
  const inFlight = useRef<AbortController | null>(null);
  const last = useRef<Asked | null>(null);
  /** The page that comes back when a request fails, and the request that failed. */
  const good = useRef<Asked | null>(null);
  const failed = useRef<Load | null>(null);

  const start = () => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    return ctrl;
  };
  /** Puts a changed page on screen, or in the page a loading request would give back. */
  const show = (next: Asked, extra: { replacing?: string | null }) => {
    last.current = good.current = next;
    const changed = (v: DoneView): DoneView => ({ ...v, items: next.items, more: next.more, ...extra });
    setView((v) => (v.status === 'done' ? changed(v) : v.status === 'loading' && v.kept ? { ...v, kept: changed(v.kept) } : v));
  };

  const load = useCallback(async (...asked: Load): Promise<boolean> => {
    const [body, chain, index, opts = {}] = asked;
    const ctrl = start();
    last.current = { body, chain, index, more: false, items: [], swaps: [], behind: opts.behind };
    failed.current = null;
    setView((v) => (opts.refresh && v.status === 'done' ? { ...v, refreshing: true, failed: undefined } : { status: 'loading', slowModel: opts.slowModel === true, kept: keptOf(v) }));
    const mood = sessionMood(body);
    const chainIds = excludeFor(chain, index);
    const send = (exclude: string[]) => ask(body, exclude, ctrl.signal, opts.slowModel);
    try {
      const data = mood ? await askForMood(chain.key, mood, index, chainIds, send) : await send(chainIds);
      // An abort while the body was read can still resolve: a newer request owns the view.
      if (ctrl.signal.aborted) return false;
      const items = shownItems(data);
      if (mood && !opts.behind) noteShown(mood, items.map((i) => i.film.id));
      // An Undo while this page loaded let its film back into the chain (`restore`).
      const shown = withPage(last.current.chain, index, items.map((i) => i.film.id));
      const more = canAskMore(shown, items.length);
      last.current = good.current = { body, chain: shown, index, more, items, swaps: [], behind: opts.behind };
      setView({ status: 'done', request: body, data, items, page: index + 1, more, refreshing: false });
      return true;
    } catch (err) {
      if (isAbort(err) || ctrl.signal.aborted) return false;
      failed.current = asked;
      if (good.current) last.current = good.current;
      setView((v) => {
        const kept = keptOf(v);
        return kept ? { ...kept, refreshing: false, replacing: null, failed: index > 0 ? 'page' : 'request' } : { status: 'error' };
      });
      return false;
    }
  }, []);

  /** "Show five more": the next page of the request on screen. */
  const more = useCallback(() => {
    const prev = last.current;
    const mood = prev && sessionMood(prev.body);
    // Who asks for the next five of a list behind the chooser has seen its first five.
    if (prev?.more && prev.behind && mood) noteShown(mood, prev.items.map((i) => i.film.id));
    return prev?.more ? load(prev.body, prev.chain, prev.chain.pages.length, { refresh: true }) : Promise.resolve(false);
  }, [load]);

  /**
   * Asks for a request: the next page when it is the one on screen and more can come, else its first page.
   * From a control of the limits (`fromLimit`) the request on screen changes nothing: that is no wish for more.
   */
  const run = useCallback(
    (body: RecommendRequestBody, { fromLimit = false, ...opts }: { slowModel?: boolean; behind?: boolean; fromLimit?: boolean } = {}): Promise<boolean> => {
      const key = requestKey(body);
      const prev = last.current?.chain.key === key ? last.current : null;
      if (prev && fromLimit && !failed.current) return Promise.resolve(false);
      return prev?.more && !failed.current && !prev.behind ? more() : load(body, newChain(key, prev?.chain.rejected), 0, opts);
    },
    [load, more],
  );

  /** "Back to the first five": the request's first page again; rejected films stay out. */
  const restart = useCallback(() => {
    const prev = last.current;
    return prev ? load(prev.body, newChain(prev.chain.key, prev.chain.rejected), 0, { refresh: true }) : Promise.resolve(false);
  }, [load]);

  /**
   * Try again: repeats the request that failed, keeping the cards on screen meanwhile. A card of the
   * same request replaced or put back since then counts.
   */
  const retry = useCallback(() => {
    if (!failed.current) return Promise.resolve(false);
    const [body, chain, index, opts] = failed.current;
    return load(body, retryChain(chain, last.current?.chain ?? chain, index), index, { ...opts, behind: false, refresh: true });
  }, [load]);

  /**
   * Replaces the card of `filmId` in its slot after a saved "Not this" or "Hide"; the other cards
   * stay. The same request is asked again with the page's `exclude` ("Not this" also leaves the
   * film out) and the reason keys the new card must not repeat (`taken`, see `heldLines`); its first film not on the page takes the slot. When none is new and the answer
   * was full, it is asked once more without the films on the page. With no film the old card stays.
   * Resolves null when a newer request took over.
   */
  const replace = useCallback(async (filmId: string, kind: ReplaceKind): Promise<Replaced | null> => {
    const prev = last.current;
    const slot = prev ? prev.items.findIndex((i) => i.film.id === filmId) : -1;
    if (!prev || slot < 0) return null;
    const ctrl = start();
    const chain = kind === 'not_this' ? withRejected(prev.chain, { reject: filmId }) : prev.chain;
    show({ ...prev, chain }, { replacing: filmId });
    const onPage = prev.items.map((i) => i.film.id);
    const body = { ...prev.body, taken: heldLines(prev.items, prev.swaps, filmId) };
    let found: ShownItem | null = null;
    let failed = false;
    // A mood request leaves out what other moods showed in this visit, as its pages do.
    const mood = sessionMood(prev.body);
    const chainIds = excludeFor(chain, prev.index);
    const session = mood ? sessionIds(chain.key, mood, chainIds) : [];
    try {
      const answer = await ask(body, capExclude(chainIds, session), ctrl.signal);
      let next = replacementOf(shownItems(answer), onPage);
      if (!next && answer.items.length >= PICKS_K) next = replacementOf(shownItems(await ask(body, capExclude([...chainIds, ...onPage], session), ctrl.signal)), onPage);
      found = next;
    } catch (err) {
      if (isAbort(err)) return null;
      failed = true;
    }
    if (ctrl.signal.aborted) return null;
    const cur = last.current!;
    if (!found) {
      show(cur, { replacing: null });
      return failed ? 'failed' : 'no-film';
    }
    const next = found;
    if (mood) noteShown(mood, [next.film.id]);
    const items = cur.items.map((i) => (i.film.id === filmId ? next : i));
    const shown = withPage(cur.chain, cur.index, [next.film.id]);
    const swap: Swap = { old: prev.items[slot]!, next, slot, kind, key: chain.key, index: prev.index };
    show({ ...cur, chain: shown, items, more: canAskMore(shown, items.length), swaps: [...cur.swaps, swap] }, { replacing: null });
    return swap;
  }, []);

  /**
   * Undo of a replacement, once the reaction is removed: the film goes back to its slot and the
   * film that took it leaves, with no request. "Not this" lets the film back into later pages.
   * A page that has changed since keeps its cards, and a full page takes no sixth; a replacement
   * running for another card keeps running. While another page loads, the page on screen is the last
   * good one. True when the film is back on the page.
   */
  const restore = useCallback((r: Swap): boolean => {
    const cur = good.current;
    if (!cur) return false;
    const back = (chain: Chain) => (r.kind === 'not_this' ? withRejected(chain, { restore: r.old.film.id }) : chain);
    const chain = back(cur.chain);
    const restored = cur.chain.key === r.key && cur.index === r.index ? restoredItems(cur.items, r) : null;
    const items = restored ?? cur.items;
    const next = { ...cur, chain, items, more: canAskMore(chain, items.length) };
    const loading = last.current !== cur ? last.current : null;
    show(next, {});
    if (loading) last.current = { ...loading, chain: back(loading.chain) };
    return restored != null;
  }, []);

  /** Drops the cards and any request in flight, for when the request they answered is gone. */
  const clear = useCallback(() => {
    inFlight.current?.abort();
    inFlight.current = null;
    last.current = good.current = failed.current = null;
    setView({ status: 'idle' });
  }, []);

  return { view, run, more, restart, retry, replace, restore, clear };
}
