'use client';

import { Bookmark, BookmarkCheck, CircleAlert, Clapperboard, EyeOff, SearchX, ThumbsDown } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import type { Understood } from '../server/recommend-service.ts';
import { LIST_OF, removeFromList, sendReaction, type CardReaction } from './feedback-client.ts';
import { FilmCard, FilmCardSkeleton } from './FilmCard.tsx';
import { SlowNote, useSlow } from './LoadState.tsx';
import { PICKS_K } from './pick-chain.ts';
import { RatingChoice } from './RatingChoice.tsx';
import { Toast, toastOf, type ToastMessage } from './Toast.tsx';
import type { PicksView, Replaced, ReplaceKind, ShownItem } from './usePicks.ts';
import { useRatings } from './useRatings.ts';
import type { Summary } from './visitor.ts';

export type DidYouMean = NonNullable<Understood['didYouMean']>;

const searchHref = (q: string) => `/search?q=${encodeURIComponent(q)}`;

export type PickReaction = Exclude<CardReaction, 'seen' | 'love' | 'dislike'>;

/** The status line after a reaction was saved. */
export function savedText(kind: PickReaction, title: string): string {
  switch (kind) {
    case 'watchlist':
      return t.actions.added(title);
    case 'hide':
      return t.actions.hidden(title);
    case 'not_this':
      return t.actions.notThisNoted(title);
  }
}

/** The status line after a card was replaced: the film that took its place, when one did. */
export const replacedText = (kind: ReplaceKind, title: string, next: string | null): string =>
  next === null ? savedText(kind, title) : kind === 'hide' ? t.actions.hiddenReplaced(title, next) : t.actions.replaced(title, next);

/** Where the focus goes once the cards have changed: a card's heading, or the list itself. */
type FocusTarget = { filmId: string } | { list: true };

/**
 * Pick cards with their reactions. Watchlist marks the card. "Not this" and "Hide" change what the
 * engine may pick, so the card's slot gets another film (`onReplace`) while the other cards stay;
 * the focus moves to the new card, or to the list when no film fits, and Undo puts the film back
 * in its slot (`onRestore`). While one card is replaced, "Not this" and "Hide" wait on every card.
 * A rating saves at once and the card stays, so the rating can be changed or cleared; the next
 * request leaves the film out. `onRated` gets the profile summary after each rating. "Five more"
 * (`onMore`) shows the next page and "Back to the first five" (`onRestart`) the first; either moves
 * the focus to the new cards. A request answered with no picks says why: a series, a title spelled
 * close to a film (`onDidYouMean` asks again with it), text that could not be read.
 */
export function PickList({
  view,
  idle,
  onRefresh,
  onRated,
  onMore,
  onRestart,
  onReplace,
  onRestore,
  onDidYouMean,
}: {
  view: PicksView;
  idle: string;
  onRefresh(): Promise<boolean>;
  onRated?(s: Summary): void;
  onMore(): Promise<boolean>;
  onRestart(): Promise<boolean>;
  onReplace(filmId: string, kind: ReplaceKind): Promise<Replaced | null>;
  onRestore(r: Replaced): boolean;
  onDidYouMean?(d: DidYouMean): void;
}) {
  const [listed, setListed] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [focusTo, setFocusTo] = useState<FocusTarget | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  /** The top of the new page, focused once a page asked for here arrives. */
  const top = useRef<HTMLElement | null>(null);
  const setTop = useCallback((el: HTMLElement | null) => {
    top.current = el;
  }, []);
  const paged = useRef(false);
  /** "No other film fits", where the card that left was. */
  const note = useRef<HTMLParagraphElement | null>(null);
  /** A "Not this" or "Hide" from its tap until its card is replaced: one at a time. */
  const replacingNow = useRef(false);
  const [pending, setPending] = useState(false);

  const data = view.status === 'done' ? view.data : null;
  const items = view.status === 'done' ? view.items : null;
  // A rating is saved with the request that brought its card: a replaced card came from a later one.
  const requestIdOf = (id: string) => items?.find((i) => i.film.id === id)?.requestId ?? data?.requestId;
  const ratings = useRatings({ say: setToast, onSaved: onRated, requestIdOf });
  useEffect(() => {
    const focus = paged.current;
    paged.current = false;
    setFocusTo(null);
    if (!data) return;
    setListed(new Set(data.items.filter((i) => i.onList).map((i) => i.film.id)));
    if (focus) {
      top.current?.focus({ preventScroll: true });
      top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [data]);
  // A replaced or restored card takes the focus once it is on screen.
  useEffect(() => {
    if (!focusTo) return;
    const el = 'filmId' in focusTo ? document.getElementById(`film-${focusTo.filmId}`) : top.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    // With no film to take its place, the note in the card's slot comes into view.
    ((!('filmId' in focusTo) && note.current) || el).scrollIntoView({ block: 'nearest' });
    setFocusTo(null);
  }, [focusTo, view]);
  const asks = useRef(0);
  const page = (go: () => Promise<boolean>) => () => {
    const ask = ++asks.current;
    paged.current = true;
    // A page that did not come (an error, or a reaction's refresh took over) moves no focus later.
    void go().then((ok) => {
      if (!ok && ask === asks.current) paged.current = false;
    });
  };

  const toggle = (set: ReadonlySet<string>, id: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  };

  /** Takes a film off the list a reaction put it on; `then` runs once that is saved. */
  const unsave = async (film: FilmView, kind: PickReaction, then: () => void) => {
    try {
      await removeFromList(film.id, LIST_OF[kind]);
      then();
    } catch {
      setToast(toastOf({ text: t.actions.failed, tone: 'error' }));
    }
  };
  const unlist = (film: FilmView) =>
    unsave(film, 'watchlist', () => {
      setListed((s) => toggle(s, film.id, false));
      setToast(toastOf({ text: t.actions.removed(film.title) }));
    });
  const undone = () => setToast(toastOf({ text: t.actions.undoneOnly }));
  const undoReplace = (r: Replaced) =>
    unsave(r.old.film, r.kind, () => {
      if (onRestore(r)) setFocusTo({ filmId: r.old.film.id });
      undone();
    });

  /** "Not this" or "Hide", once saved: another film takes the card's slot. */
  const replaceCard = async (film: FilmView, kind: ReplaceKind) => {
    const r = await onReplace(film.id, kind);
    if (!r) {
      // A newer request took over the page; the reaction is saved all the same.
      setToast(toastOf({ text: savedText(kind, film.title), onUndo: () => void unsave(film, kind, undone) }));
      return;
    }
    setFocusTo(r.next ? { filmId: r.next.film.id } : { list: true });
    if (r.failed) return setToast(toastOf({ text: t.actions.replaceFailed, tone: 'error' }));
    const next = r.next;
    if (next?.onList) setListed((s) => toggle(s, next.film.id, true));
    setToast(toastOf({ text: replacedText(kind, film.title, next?.film.title ?? null), onUndo: () => void undoReplace(r) }));
  };

  const react = async (item: ShownItem, kind: PickReaction) => {
    if (kind === 'watchlist') return save(item, kind);
    // From the tap on, so a second tap while the first is saved does not start another.
    if (replacingNow.current) return;
    replacingNow.current = true;
    setPending(true);
    try {
      await save(item, kind);
    } finally {
      replacingNow.current = false;
      setPending(false);
    }
  };

  const save = async (item: ShownItem, kind: PickReaction) => {
    const { film } = item;
    setBusy(film.id);
    if (kind === 'watchlist' && listed.has(film.id)) {
      await unlist(film);
      setBusy(null);
      return;
    }
    if (kind === 'watchlist') setListed((s) => toggle(s, film.id, true));
    try {
      await sendReaction(film.id, kind, { requestId: item.requestId });
    } catch {
      if (kind === 'watchlist') setListed((s) => toggle(s, film.id, false));
      setToast(toastOf({ text: t.actions.failed, tone: 'error' }));
      return;
    } finally {
      setBusy(null);
    }
    if (kind === 'watchlist') setToast(toastOf({ text: savedText(kind, film.title), onUndo: () => void unlist(film) }));
    else await replaceCard(film, kind);
  };

  const locked = pending || (view.status === 'done' && (view.replacing != null || view.refreshing));
  return (
    <>
      <div aria-live="polite">
        <Picks view={view} idle={idle} top={setTop} note={note} onRetry={() => void onRefresh()} onMore={page(onMore)} onRestart={page(onRestart)} onDidYouMean={onDidYouMean}>
          {(item, replacing) => {
            const { film } = item;
            const isBusy = busy === film.id || replacing;
            return {
              actions: (
                <>
                  <WatchlistButton on={listed.has(film.id)} disabled={isBusy} onClick={() => void react(item, 'watchlist')} />
                  <NotThisButton disabled={isBusy || locked} onClick={() => void react(item, 'not_this')} />
                </>
              ),
              details: (
                <>
                  <RatingChoice title={film.title} value={ratings.levelOf(film.id)} prompt={t.rating.prompt} onChange={(level) => void ratings.rate(film, level)} />
                  <HideButton disabled={isBusy || locked} onClick={() => void react(item, 'hide')} />
                </>
              ),
            };
          }}
        </Picks>
      </div>
      <Toast message={toast} onClose={closeToast} />
    </>
  );
}

/** "Add to list", or "On your list" once the film is on it. */
export function WatchlistButton({ on, disabled, onClick }: { on: boolean; disabled: boolean; onClick(): void }) {
  return (
    <button type="button" className="action action-primary" aria-pressed={on} disabled={disabled} onClick={onClick} data-action="watchlist">
      {on ? <BookmarkCheck className="icon" aria-hidden="true" /> : <Bookmark className="icon" aria-hidden="true" />}
      <span>{on ? t.actions.onList : t.actions.watchlist}</span>
    </button>
  );
}

/** "Not this": fewer films like this one. */
export function NotThisButton({ disabled, onClick }: { disabled: boolean; onClick(): void }) {
  return (
    <button type="button" className="action action-quiet" disabled={disabled} onClick={onClick} data-action="not_this">
      <ThumbsDown className="icon" aria-hidden="true" />
      <span>{t.actions.notThis}</span>
    </button>
  );
}

/** "Hide", in a card's details: the film never comes back. */
export function HideButton({ disabled, onClick }: { disabled: boolean; onClick(): void }) {
  return (
    <button type="button" className="action action-quiet action-hide" disabled={disabled} onClick={onClick} data-action="hide">
      <EyeOff className="icon" aria-hidden="true" />
      <span>{t.actions.hide}</span>
    </button>
  );
}

/** What a card offers: `actions` in its row, `details` behind "More". */
export interface CardControls {
  actions: ReactNode;
  details: ReactNode;
}

/** Picks still loading after 8 s say so. */
const PICKS_SLOW_MS = 8_000;

/**
 * The states of a pick list, with each card's controls from `controls`; a card being replaced is
 * marked busy. A later page says which picks it holds; `top` is its list, or the end note when nothing is left.
 */
function Picks({
  view,
  idle,
  top,
  note,
  onRetry,
  onMore,
  onRestart,
  onDidYouMean,
  children: controls,
}: {
  view: PicksView;
  idle: string;
  top(el: HTMLElement | null): void;
  note: RefObject<HTMLParagraphElement | null>;
  onRetry(): void;
  onMore(): void;
  onRestart(): void;
  onDidYouMean?(d: DidYouMean): void;
  children(item: ShownItem, replacing: boolean): CardControls;
}) {
  const slow = useSlow(view.status === 'loading' ? view : null, PICKS_SLOW_MS);
  switch (view.status) {
    case 'idle':
      return (
        <div className="state">
          <Clapperboard className="state-icon" aria-hidden="true" />
          <p>{idle}</p>
        </div>
      );
    case 'loading':
      return (
        <div className="results" data-testid="loading">
          <p className="note">{view.slowModel ? t.tonight.loadingModel : t.tonight.loading}</p>
          {slow && <SlowNote />}
          <ul className="card-list" aria-hidden="true">
            {Array.from({ length: PICKS_K }, (_, i) => (
              <li key={i}>
                <FilmCardSkeleton />
              </li>
            ))}
          </ul>
        </div>
      );
    case 'error':
      return (
        <div className="state state-error" role="alert" data-testid="picks-error">
          <CircleAlert className="state-icon" aria-hidden="true" />
          <h3 className="state-title">{t.tonight.errorTitle}</h3>
          <p>{view.message}</p>
          <button type="button" className="button button-ghost" onClick={onRetry}>
            {t.tonight.retry}
          </button>
        </div>
      );
    case 'done': {
      const { request, data, items, page, more, refreshing, replacing, noReplacement, placed } = view;
      const { understood } = data;
      if (data.items.length === 0 && page === 1) return <NoPicks understood={understood} text={request.text} onDidYouMean={onDidYouMean} />;
      if (data.items.length === 0)
        return (
          <div className="state">
            <SearchX className="state-icon" aria-hidden="true" />
            <p ref={top} tabIndex={-1} data-testid="no-more">
              {t.tonight.noMore}
            </p>
            <button type="button" className="button button-ghost" onClick={onRestart} data-testid="picks-restart">
              {t.tonight.restart}
            </button>
          </div>
        );
      const first = (page - 1) * PICKS_K;
      return (
        <div className={refreshing ? 'results is-refreshing' : 'results'} aria-busy={refreshing}>
          {refreshing && <p className="note">{t.actions.refreshing}</p>}
          {page > 1 && (
            <div className="picks-page">
              <p className="note" data-testid="picks-page">
                {t.tonight.page(first + 1, first + items.length)}
              </p>
              <button type="button" className="link-button" onClick={onRestart} data-testid="picks-restart">
                {t.tonight.restart}
              </button>
            </div>
          )}
          {!refreshing && page === 1 && data.items.length < PICKS_K && <p className="note">{t.tonight.fewer(data.items.length)}</p>}
          {page === 1 && understood.kidsFill && (
            <p className="note" data-testid="kids-fill">
              {t.tonight.kidsFill(understood.kidsFill.fit)}
            </p>
          )}
          <ol className="card-list" start={first + 1} aria-label={t.tonight.resultsTitle} ref={top} tabIndex={-1}>
            {items.flatMap((item, n) => {
              const isReplaced = replacing === item.film.id;
              const card = controls(item, isReplaced);
              // A card being replaced or put in a slot is named by the status line, so the list does not read it too.
              const quiet = isReplaced || placed?.includes(item.film.id);
              const slot = (
                <li key={item.film.id} aria-live={quiet ? 'off' : undefined}>
                  <FilmCard film={item.film} why={item.why} reasons={item.reasons} actions={card.actions} details={card.details} replacing={isReplaced} />
                </li>
              );
              return n === noReplacement ? [noFilmFits(note), slot] : [slot];
            })}
            {noReplacement != null && noReplacement >= items.length && noFilmFits(note)}
          </ol>
          {more && (
            <button type="button" className="button button-ghost picks-more" aria-disabled={refreshing} onClick={refreshing ? undefined : onMore} data-testid="more-picks">
              {t.tonight.more}
            </button>
          )}
        </div>
      );
    }
  }
}

/** "No other film fits", in the slot of the card that left. */
const noFilmFits = (note: RefObject<HTMLParagraphElement | null>) => (
  <li key="no-replacement">
    <p className="note picks-no-replacement" ref={note} data-testid="no-replacement">
      {t.tonight.noReplacement}
    </p>
  </li>
);

/**
 * Why a request has no picks. A series, a close title and unread text are answered with no picks on
 * purpose, so default picks never pass for an answer; anything else fits no film.
 */
function NoPicks({ understood, text, onDidYouMean }: { understood: Understood; text?: string; onDidYouMean?(d: DidYouMean): void }) {
  const { series, didYouMean } = understood;
  const unclear = understood.unclear && text;
  return (
    <div className="state">
      <SearchX className="state-icon" aria-hidden="true" />
      {series ? (
        <>
          <p data-testid="series-notice">{t.tonight.series(series.title)}</p>
          <Link className="button button-ghost" href={searchHref(series.title)} data-testid="series-search">
            {t.tonight.seriesSearch(series.title)}
          </Link>
        </>
      ) : didYouMean && onDidYouMean ? (
        <button type="button" className="button" onClick={() => onDidYouMean(didYouMean)} data-testid="did-you-mean">
          {t.tonight.didYouMean(didYouMean.title, didYouMean.year)}
        </button>
      ) : unclear ? (
        <>
          <p data-testid="unclear">{t.tonight.unclear(unclear)}</p>
          <Link className="button button-ghost" href={searchHref(unclear)} data-testid="unclear-search">
            {t.tonight.unclearSearch}
          </Link>
        </>
      ) : (
        <p data-testid="empty">{t.tonight.empty}</p>
      )}
    </div>
  );
}
