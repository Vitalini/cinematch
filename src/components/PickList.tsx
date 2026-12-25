'use client';

import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Axes } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import type { Understood } from '../server/recommend-core.ts';
import type { RequestPart } from '../server/request-parts.ts';
import { saveFailure } from './api-client.ts';
import { removeFromList, sendReaction, undoReaction } from './feedback-client.ts';
import { listShots } from './film-art.ts';
import { FilmCard, FilmCardSkeleton } from './FilmCard.tsx';
import { messageOf, type CardMessage } from './InlineMessage.tsx';
import { LoadError, SlowNote, useSlow } from './LoadState.tsx';
import { NothingFits } from './NothingFits.tsx';
import { PICKS_K, requestOfCard } from './pick-chain.ts';
import { PickThumbs } from './PickThumbs.tsx';
import type { PicksView, Replaced, ReplaceKind, ShownItem, Swap } from './usePicks.ts';
import { useRatings } from './useRatings.ts';
import type { Summary } from './visitor.ts';

export type DidYouMean = NonNullable<Understood['didYouMean']>;

const searchHref = (q: string) => `/search?q=${encodeURIComponent(q)}`;

/** What a replaced card's slot says under the new film's actions: "Heat is out of these picks." */
export const outOfPicks = (title: string): Omit<CardMessage, 'id'> => {
  const text = t.actions.outOfPicks(title);
  return { text, mark: { start: text.indexOf(title), length: title.length } };
};

/** The card heading that takes the focus once the cards have changed; `reveal` scrolls to it. */
type FocusTarget = { filmId: string; reveal: boolean };

/**
 * The picks: one film is open, and a row of pictures opens another. All cards stay mounted, so each
 * keeps its detail, its rating and its message; only the open one is shown and draws pictures.
 * `before` stands over the title, `notes` under the row, and `after` between the row and the detail. "Add to list" marks the card. "Not this" and "Hide" change what
 * the engine may pick, so the card's slot gets another film (`onReplace`) while the other cards
 * stay and the page does not scroll; the focus moves to the new card, and Undo puts the film back in
 * its slot (`onRestore`). A reply for a card that is not open any more moves no focus: the status line
 * says it. When no other film comes, the old card stays and says why. While one card
 * is replaced, "Not this" and "Hide" wait on every card. A rating saves at once and the card stays,
 * so the rating can be changed or cleared; the next request leaves the film out. `onRated` gets the
 * profile summary after each rating. Every message shows on its own card, and one status line reads
 * the changes and how many films arrived. "Show five more" (`onMore`) shows the next page and "Back to the first five" (`onRestart`)
 * the first; either moves the focus to the new cards. A request answered with no picks says why: a
 * series, a title spelled close to a film (`onDidYouMean` asks again with it), text that could not
 * be read.
 */
export function PickList({
  view,
  subject,
  lovedAxes,
  onRetry,
  onRated,
  onMore,
  onRestart,
  onReplace,
  onRestore,
  onChangeLimits,
  onDidYouMean,
  onDrop,
  onPosition,
  before,
  notes: under,
  after,
}: {
  view: PicksView;
  /** What the picks are for, as the status line says it: Five films "for Cozy". */
  subject?: string;
  /** The average mood of the films this profile loved, marked on every card's scales. */
  lovedAxes?: Axes;
  onRetry(): Promise<boolean>;
  onRated?(s: Summary): void;
  onMore(): Promise<boolean>;
  onRestart(): Promise<boolean>;
  onReplace(filmId: string, kind: ReplaceKind): Promise<Replaced | null>;
  onRestore(r: Swap): boolean;
  onChangeLimits?(): void;
  onDidYouMean?(d: DidYouMean): void;
  /** Asks again without one limit of a request that no film fits. */
  onDrop?(part: RequestPart): void;
  /** Which pick is open: "Pick 2 of 5", or nothing without a choice of films. */
  onPosition?(position: string): void;
  before?: ReactNode;
  notes?: ReactNode;
  after?: ReactNode;
}) {
  const data = view.status === 'done' ? view.data : null;
  /** The open film, by its place in the set; a new set opens its first film. */
  const [open, setOpen] = useState(0);
  const [openIn, setOpenIn] = useState(data);
  if (data && data !== openIn) {
    setOpenIn(data);
    setOpen(0);
  }
  const [listed, setListed] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<ReadonlyMap<string, CardMessage>>(new Map());
  /** The last change, for the status line: a failure on the open card is an alert of its own. */
  const [spoken, setSpoken] = useState<CardMessage | null>(null);
  const [focusTo, setFocusTo] = useState<FocusTarget | null>(null);
  /** The top of the new page, focused once a page asked for here arrives. */
  const top = useRef<HTMLElement | null>(null);
  const setTop = useCallback((el: HTMLElement | null) => {
    top.current = el;
  }, []);
  const paged = useRef(false);
  /** The answer whose cards were set up: it comes back as it was when a later request fails. */
  const setUp = useRef<typeof data>(null);
  /** A "Not this" or "Hide" from its tap until its card is replaced: one at a time. */
  const replacingNow = useRef(false);
  const [pending, setPending] = useState(false);

  const openId = useRef<string | undefined>(undefined);
  const say = (m: CardMessage, filmId: string) => {
    setNotes((all) => new Map(all).set(filmId, m));
    // A failure is an alert on its card, and a card that is not open is silent.
    if (m.tone !== 'error' || filmId !== openId.current) setSpoken(m);
  };
  const quiet = (filmId: string) => setNotes((all) => new Map([...all].filter(([id]) => id !== filmId)));

  const items = view.status === 'done' ? view.items : null;
  const shots = useMemo(() => listShots(items?.map((i) => i.film) ?? []), [items]);
  const position = items && items.length > 1 ? t.tonight.position(open + 1, items.length) : '';
  useEffect(() => {
    openId.current = items?.[open]?.film.id;
    onPosition?.(position);
  }, [items, open, position]);
  const choose = (index: number) => {
    setOpen(index);
    setFocusTo({ filmId: items![index]!.film.id, reveal: true });
  };
  const requestIdOf = (id: string) => requestOfCard(items, data, id);
  const ratings = useRatings({ say, onSaved: onRated, requestIdOf, savedText: t.rating.savedNext });
  useEffect(() => {
    const focus = paged.current;
    paged.current = false;
    setFocusTo(null);
    if (!data || data === setUp.current) return;
    setUp.current = data;
    setNotes(new Map());
    setSpoken(null);
    setListed(new Set(data.items.filter((i) => i.onList).map((i) => i.film.id)));
    if (focus) {
      top.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [data]);
  // A chosen, replaced or restored card takes the focus once it is on screen, and only as the open one.
  useEffect(() => {
    const el = focusTo && document.getElementById(`film-${focusTo.filmId}`);
    if (!el) return;
    if (focusTo.filmId === openId.current) {
      el.focus({ preventScroll: true });
      if (focusTo.reveal) el.scrollIntoView({ block: 'nearest' });
    }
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

  const mark = (id: string, on: boolean, listEnded = false) => {
    setListed((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    ratings.setListEnded(id, listEnded);
  };
  const isListed = (id: string) => listed.has(id) && !ratings.listEnded(id);

  /** Puts a film on the list or takes it off; the button changes at once, and back when the save fails. */
  const setOnList = async (item: ShownItem, on: boolean, undo = false) => {
    const { id } = item.film;
    const [was, ended] = [listed.has(id), ratings.listEnded(id)];
    quiet(id);
    setBusy(id);
    mark(id, on);
    try {
      await (on ? sendReaction(id, 'watchlist', { requestId: item.requestId ?? undefined }) : removeFromList(id, 'watchlist'));
      if (undo) say(messageOf({ text: t.actions.undoneOnly }), id);
      else if (!on) say(messageOf({ text: t.actions.removedHere, onUndo: () => void setOnList(item, true, true) }), id);
    } catch (err) {
      mark(id, was, ended);
      say(messageOf({ text: t.actions[saveFailure(err)], tone: 'error', onRetry: () => void setOnList(item, on, undo) }), id);
    } finally {
      setBusy(null);
    }
  };

  /** Undo of a swap: its reaction is taken back, then the first film goes back to its slot. */
  const undoSwap = async (r: Swap, reactionId: number) => {
    const { id } = r.old.film;
    try {
      await undoReaction(reactionId);
    } catch (err) {
      return say(messageOf({ text: t.actions[saveFailure(err)], tone: 'error', onRetry: () => void undoSwap(r, reactionId) }), r.next.film.id);
    }
    if (onRestore(r)) setFocusTo({ filmId: id, reveal: false });
    quiet(r.next.film.id);
    say(messageOf({ text: t.actions.undoneOnly }), id);
  };

  /**
   * "Not this" or "Hide": saves the reaction, then asks for the film that takes the slot. A retry
   * runs only the step that failed: `saved`, the row of the reaction, skips the first one.
   */
  const reject = async (item: ShownItem, kind: ReplaceKind, saved?: number): Promise<void> => {
    // From the tap on, so a second tap while the first is saved does not start another.
    if (replacingNow.current) return;
    replacingNow.current = true;
    setPending(true);
    const { film } = item;
    quiet(film.id);
    try {
      let reactionId = saved;
      if (reactionId == null) {
        setBusy(film.id);
        try {
          ({ reactionId } = await sendReaction(film.id, kind, { requestId: item.requestId ?? undefined }));
        } catch (err) {
          return say(messageOf({ text: t.actions[saveFailure(err)], tone: 'error', onRetry: () => void reject(item, kind) }), film.id);
        } finally {
          setBusy(null);
        }
      }
      const r = await onReplace(film.id, kind);
      // Null: a newer request took over the page; the reaction is saved all the same.
      if (!r) return;
      const swapped = typeof r === 'object';
      setFocusTo({ filmId: swapped ? r.next.film.id : film.id, reveal: kind === 'hide' });
      if (r === 'failed') return say(messageOf({ text: t.actions.replaceFailed, tone: 'error', onRetry: () => void reject(item, kind, reactionId) }), film.id);
      if (r === 'no-film') return say(messageOf({ text: t.tonight.noReplacement, onChangeLimits }), film.id);
      if (r.next.onList) mark(r.next.film.id, true);
      say(messageOf({ ...outOfPicks(film.title), onUndo: () => void undoSwap(r, reactionId) }), r.next.film.id);
    } finally {
      replacingNow.current = false;
      setPending(false);
    }
  };

  const locked = pending || (view.status === 'done' && (view.replacing != null || view.refreshing));
  const arrived = view.status === 'done' && !view.failed && !view.refreshing ? t.tonight.arrived(view.data.items.length, subject) : null;
  return (
    <>
      <Picks
        view={view}
        top={setTop}
        notes={under}
        before={before}
        after={after}
        onRetry={() => void onRetry()}
        onRetryPage={page(onRetry)}
        onMore={page(onMore)}
        onRestart={page(onRestart)}
        onChangeLimits={onChangeLimits}
        onDidYouMean={onDidYouMean}
        onDrop={onDrop}
        open={open}
      >
        {(item, index, replacing, underCard) => {
          const { film } = item;
          return (
            <FilmCard
              film={film}
              why={item.why}
              whyTitle={item.whyTitle}
              reasons={item.reasons}
              lovedAxes={lovedAxes}
              replacing={replacing}
              message={notes.get(film.id)}
              shown={index === open}
              shot={shots[index]}
              under={
                index === open && (
                  <div className="card-under">
                    {items!.length > 1 && <PickThumbs films={items!.map((i) => i.film)} shots={shots} open={open} onOpen={choose} />}
                    {underCard}
                  </div>
                )
              }
              before={index === open && before}
              after={index === open && after}
              controls={{
                listed: isListed(film.id),
                seen: ratings.seen(film.id),
                level: ratings.levelOf(film.id),
                busy: busy === film.id || replacing,
                locked,
                onList: () => void setOnList(item, !isListed(film.id)),
                onSeen: () => void ratings.see(film, null, isListed(film.id)),
                onNotThis: () => void reject(item, 'not_this'),
                onRate: (level) => void ratings.rate(film, level, null, isListed(film.id)),
                onHide: () => void reject(item, 'hide'),
              }}
            />
          );
        }}
      </Picks>
      <p className="visually-hidden" role="status" data-testid="picks-status">
        {spoken ? <span key={spoken.id}>{spoken.text}</span> : arrived}
      </p>
    </>
  );
}

/** Loading picks say what is happening after 1 s, and that it is slow after 8 s. */
const PICKS_WORDS_MS = 1_000;
const PICKS_SLOW_MS = 8_000;

/**
 * The states of a pick list, each card drawn by `children` with the lines that stand under the row
 * of films. A later page says which picks it holds; `top` is its list, or the end note when nothing
 * is left.
 */
function Picks({
  view,
  top,
  onRetry,
  onRetryPage,
  onMore,
  onRestart,
  onChangeLimits,
  onDidYouMean,
  onDrop,
  open,
  before,
  notes,
  after,
  children: card,
}: {
  view: PicksView;
  top(el: HTMLElement | null): void;
  onRetry(): void;
  /** Try again after "Show five more" failed: the focus follows to the new page. */
  onRetryPage(): void;
  onMore(): void;
  onRestart(): void;
  onChangeLimits?(): void;
  onDidYouMean?(d: DidYouMean): void;
  /** Asks again without one limit of a request that no film fits. */
  onDrop?(part: RequestPart): void;
  open: number;
  before?: ReactNode;
  notes?: ReactNode;
  after?: ReactNode;
  children(item: ShownItem, index: number, replacing: boolean, under: ReactNode): ReactNode;
}) {
  const wait = view.status === 'loading' ? view : null;
  const worded = useSlow(wait, PICKS_WORDS_MS);
  const slow = useSlow(wait, PICKS_SLOW_MS);
  switch (view.status) {
    // A kept request is on its way from the first paint.
    case 'idle':
    case 'loading':
      return (
        <div className="results" data-testid="loading">
          <FilmCardSkeleton
            words={<div role="status">{slow ? <SlowNote /> : worded && <p className="note">{wait?.slowModel ? t.tonight.loadingModel : t.tonight.loading}</p>}</div>}
            under={
              <div className="card-under">
                <div className="pick-thumbs skeleton" aria-hidden="true">
                  {Array.from({ length: PICKS_K }, (_, i) => (
                    <div key={i} className="skeleton-block pick-thumb-art" />
                  ))}
                </div>
                {notes}
              </div>
            }
            before={before}
            after={after}
          />
        </div>
      );
    case 'error':
      return (
        <>
          <Dusk />
          {notes}
          <LoadError testId="picks-error" message={t.tonight.failed} onRetry={onRetry} />
        </>
      );
    case 'done': {
      const { request, data, items, page, more, refreshing, replacing, failed } = view;
      const { understood } = data;
      const error = failed && <LoadError testId="picks-error" message={t.tonight.failed} onRetry={failed === 'page' ? onRetryPage : onRetry} />;
      if (data.items.length === 0 && page === 1)
        return (
          <>
            <Dusk />
            {notes}
            {error}
            <NoPicks understood={understood} text={request.text} onDidYouMean={onDidYouMean} onDrop={onDrop} />
          </>
        );
      if (data.items.length === 0)
        return (
          <div className="state">
            <Dusk />
            <SearchX className="state-icon" aria-hidden="true" />
            <p ref={top} tabIndex={-1} data-testid="no-more">
              {t.tonight.noMore}
            </p>
            {error}
            <button type="button" className="button button-ghost" onClick={onRestart} data-testid="picks-restart">
              {t.tonight.restart}
            </button>
          </div>
        );
      const first = (page - 1) * PICKS_K;
      const under = (
        <>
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
          {!refreshing && page === 1 && data.items.length < PICKS_K && (
            <p className="note short-set" data-testid="short-set">
              {t.tonight.fewer(data.items.length)}{' '}
              {onChangeLimits && (
                <>
                  <button type="button" className="link-button" onClick={onChangeLimits}>
                    {t.tonight.changeLimits}
                  </button>{' '}
                  {t.tonight.fewerMore}
                </>
              )}
            </p>
          )}
          {page === 1 && understood.kidsFill && (
            <p className="note" data-testid="kids-fill">
              {t.tonight.kidsFill(understood.kidsFill.fit)}
            </p>
          )}
          {notes}
          {failed === 'page' && error}
          {more && (
            <button type="button" className="button button-ghost picks-more" aria-disabled={refreshing} onClick={refreshing ? undefined : onMore} data-testid="more-picks">
              {t.tonight.more}
            </button>
          )}
        </>
      );
      return (
        <div className={refreshing ? 'results is-refreshing' : 'results'} aria-busy={refreshing}>
          {failed === 'request' && error}
          {refreshing && (
            <p className="note results-refreshing" role="status">
              {t.actions.refreshing}
            </p>
          )}
          <ol className="card-list" start={first + 1} aria-label={t.tonight.resultsTitle(items.length)} ref={top} tabIndex={-1}>
            {items.map((item, i) => (
              <li key={item.film.id} hidden={i !== open}>
                {card(item, i, replacing === item.film.id, under)}
              </li>
            ))}
          </ol>
        </div>
      );
    }
  }
}

/** The sky behind the folded request while there is no film to show. */
const Dusk = () => <div className="card-scene dusk" aria-hidden="true" />;

/**
 * Why a request has no picks. A series, a close title and unread text are answered with no picks on
 * purpose, so default picks never pass for an answer; anything else fits no film.
 */
function NoPicks({ understood, text, onDidYouMean, onDrop }: { understood: Understood; text?: string; onDidYouMean?(d: DidYouMean): void; onDrop?(part: RequestPart): void }) {
  const { series, didYouMean } = understood;
  const unclear = understood.unclear && text;
  if (!series && !didYouMean && !unclear) return <NothingFits understood={understood} onDrop={onDrop} />;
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
      ) : didYouMean ? (
        <button type="button" className="link-button" onClick={() => onDidYouMean?.(didYouMean)} data-testid="did-you-mean">
          {t.tonight.didYouMean(didYouMean.title)}
        </button>
      ) : unclear ? (
        <>
          <p data-testid="unclear">{t.tonight.unclear}</p>
          <Link className="button button-ghost" href={searchHref(unclear)} data-testid="unclear-search">
            {t.tonight.unclearSearch}
          </Link>
        </>
      ) : null}
    </div>
  );
}
