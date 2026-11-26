'use client';

import { Bookmark, BookmarkCheck, CircleAlert, Clapperboard, EyeOff, SearchX, ThumbsDown } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { LIST_OF, removeFromList, sendReaction, type CardReaction } from './feedback-client.ts';
import { FilmCard, FilmCardSkeleton } from './FilmCard.tsx';
import { RatingPicker } from './RatingPicker.tsx';
import { SeenToggle } from './SeenToggle.tsx';
import { Toast, toastOf, type ToastMessage } from './Toast.tsx';
import type { PicksView } from './usePicks.ts';
import { useSeen } from './useSeen.ts';

export const PICKS_K = 5;

export type PickReaction = Exclude<CardReaction, 'seen' | 'love' | 'dislike'>;

/** The status line after a reaction was saved; outside the pick list it does not mention the picks. */
export function savedText(kind: PickReaction, title: string, onPicks = true): string {
  switch (kind) {
    case 'watchlist':
      return t.actions.added(title);
    case 'hide':
      return t.actions.hidden(title);
    case 'not_this':
      return onPicks ? t.actions.notThisDone(title) : t.actions.notThisNoted(title);
  }
}

/**
 * Pick cards with their reactions. Watchlist marks the card; "not this" and hide change what the
 * engine may pick, so they rebuild the list through `onRefresh`. The seen mark saves at once and
 * offers a rating; the list is rebuilt when the offer closes. A hidden card leaves at once, and
 * every reaction can be undone from the status line.
 */
export function PickList({ view, idle, onRefresh }: { view: PicksView; idle: string; onRefresh(): Promise<boolean> }) {
  const [listed, setListed] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  // A new pick list brings its own cards; cards hidden from the old one are not in it.
  const data = view.status === 'done' ? view.data : null;
  const seen = useSeen({ say: setToast, onSettled: onRefresh, requestId: data?.requestId });
  useEffect(() => {
    setGone(new Set());
    if (data) setListed(new Set(data.items.filter((i) => i.onList).map((i) => i.film.id)));
  }, [data]);

  const toggle = (set: ReadonlySet<string>, id: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  };

  const undo = (film: FilmView, kind: PickReaction) => async () => {
    try {
      await removeFromList(film.id, LIST_OF[kind]);
      if (kind === 'watchlist') {
        setListed((s) => toggle(s, film.id, false));
        setToast(toastOf({ text: t.actions.removed(film.title) }));
      } else {
        setToast(toastOf({ text: t.actions.undone }));
        await onRefresh();
      }
    } catch {
      setToast(toastOf({ text: t.actions.failed, tone: 'error' }));
    }
  };

  const react = async (film: FilmView, kind: PickReaction) => {
    if (kind === 'watchlist' && listed.has(film.id)) {
      setBusy(film.id);
      await undo(film, 'watchlist')();
      setBusy(null);
      return;
    }
    setBusy(film.id);
    if (kind === 'hide') setGone((s) => toggle(s, film.id, true));
    if (kind === 'watchlist') setListed((s) => toggle(s, film.id, true));
    try {
      await sendReaction(film.id, kind, data ? { requestId: data.requestId } : {});
      setToast(toastOf({ text: savedText(kind, film.title), onUndo: () => void undo(film, kind)() }));
      if (kind !== 'watchlist') await onRefresh();
    } catch {
      if (kind === 'hide') setGone((s) => toggle(s, film.id, false));
      if (kind === 'watchlist') setListed((s) => toggle(s, film.id, false));
      setToast(toastOf({ text: t.actions.failed, tone: 'error' }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div aria-live="polite">
        <Picks view={view} idle={idle} onRetry={() => void onRefresh()}>
          {(film) => {
            if (gone.has(film.id)) return null;
            const state = seen.stateOf(film.id);
            const isBusy = busy === film.id || seen.busy === film.id;
            return (
              <>
                <div className="card-actions" role="group" aria-label={t.actions.group(film.title)}>
                  <button type="button" className="action action-primary" aria-pressed={listed.has(film.id)} disabled={isBusy} onClick={() => void react(film, 'watchlist')} data-action="watchlist">
                    {listed.has(film.id) ? <BookmarkCheck className="icon" aria-hidden="true" /> : <Bookmark className="icon" aria-hidden="true" />}
                    <span>{listed.has(film.id) ? t.actions.onList : t.actions.watchlist}</span>
                  </button>
                  <SeenToggle pressed={state.seen} busy={isBusy} onToggle={() => void seen.toggle(film, state)} />
                  <button type="button" className="action action-quiet" disabled={isBusy} onClick={() => void react(film, 'not_this')} data-action="not_this">
                    <ThumbsDown className="icon" aria-hidden="true" />
                    <span>{t.actions.notThis}</span>
                  </button>
                  <button type="button" className="action action-quiet" disabled={isBusy} onClick={() => void react(film, 'hide')} data-action="hide">
                    <EyeOff className="icon" aria-hidden="true" />
                    <span>{t.actions.hide}</span>
                  </button>
                </div>
                {seen.offer === film.id && <RatingPicker title={film.title} busy={isBusy} onRate={(n) => void seen.rate(film, n)} onSkip={() => void seen.skip(film)} />}
              </>
            );
          }}
        </Picks>
      </div>
      <Toast message={toast} onClose={closeToast} />
    </>
  );
}

/** The states of a pick list, with `actions` rendered under each card. Hidden cards render nothing. */
function Picks({ view, idle, onRetry, children: actions }: { view: PicksView; idle: string; onRetry(): void; children(film: FilmView): ReactNode }) {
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
        <div className="state state-error" role="alert">
          <CircleAlert className="state-icon" aria-hidden="true" />
          <h3 className="state-title">{t.tonight.errorTitle}</h3>
          <p>{view.message}</p>
          <button type="button" className="button button-ghost" onClick={onRetry}>
            {t.tonight.retry}
          </button>
        </div>
      );
    case 'done': {
      const { items, understood } = view.data;
      if (items.length === 0)
        return (
          <div className="state" data-testid={understood.unclear ? 'unclear' : 'empty'}>
            <SearchX className="state-icon" aria-hidden="true" />
            <p>{understood.unclear ? t.tonight.unclear : t.tonight.empty}</p>
          </div>
        );
      return (
        <div className={view.refreshing ? 'results is-refreshing' : 'results'} aria-busy={view.refreshing}>
          {view.refreshing && <p className="note">{t.actions.refreshing}</p>}
          {!view.refreshing && items.length < PICKS_K && <p className="note">{t.tonight.fewer(items.length)}</p>}
          <ol className="card-list" aria-label={t.tonight.resultsTitle}>
            {items.map((item, i) => {
              const below = actions(item.film);
              return below === null ? null : (
                <li key={item.film.id}>
                  <FilmCard film={item.film} reasons={item.reasons} index={i}>
                    {below}
                  </FilmCard>
                </li>
              );
            })}
          </ol>
        </div>
      );
    }
  }
}
