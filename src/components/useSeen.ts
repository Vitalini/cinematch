'use client';

import { useState } from 'react';
import { t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import type { SeenKind } from '../server/reactions.ts';
import { removeFromList, sendReaction } from './feedback-client.ts';
import { toastOf, type ToastMessage } from './Toast.tsx';

export interface SeenState {
  seen: boolean;
  rating: number | null;
  /** The stored kind when known: an undo puts back a love or a dislike, not a plain seen. */
  seenKind?: SeenKind | null;
}

/**
 * The seen mark of a set of cards. A tap saves "seen" at once and opens the rating offer on that
 * card; a rating or "Skip" closes it and calls `onSettled`. A tap on a pressed mark takes the film
 * off the history, with an undo that marks it seen again with its old kind and rating.
 */
export function useSeen({ say, onSettled, requestId }: { say(m: ToastMessage): void; onSettled?(film: FilmView): unknown; requestId?: string }) {
  const [marks, setMarks] = useState<ReadonlyMap<string, SeenState>>(new Map());
  const [offer, setOffer] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const set = (id: string, state: SeenState) => setMarks((m) => new Map(m).set(id, state));
  const failed = () => say(toastOf({ text: t.actions.failed, tone: 'error' }));
  const extra = (rating?: number | null) => ({ ...(rating != null ? { rating } : {}), ...(requestId ? { requestId } : {}) });

  /** Runs one request with the card busy; false when it failed. */
  const run = async (id: string, action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(id);
    try {
      await action();
      return true;
    } catch {
      failed();
      return false;
    } finally {
      setBusy(null);
    }
  };

  const mark = async (film: FilmView, rating: number | null, kind: SeenKind = 'seen') => {
    // Only "seen" takes a rating; a love or dislike without one is sent as it was stored.
    const sent: SeenKind = rating == null ? kind : 'seen';
    if (!(await run(film.id, () => sendReaction(film.id, sent, extra(rating))))) return false;
    set(film.id, { seen: true, rating, seenKind: sent });
    return true;
  };

  const unmark = async (film: FilmView, before: SeenState) => {
    if (!(await run(film.id, () => removeFromList(film.id, 'history')))) return;
    set(film.id, { seen: false, rating: null });
    // The undo of a first mark runs from an older render, so the offer is read from the state.
    setOffer((o) => (o === film.id ? null : o));
    say(
      toastOf({
        text: t.seen.unmarked(film.title),
        onUndo: () =>
          void mark(film, before.rating, before.seenKind ?? 'seen').then((ok) => ok && say(toastOf({ text: t.actions.undone }))),
      }),
    );
  };

  return {
    offer,
    busy,
    /** The state of a film: the last change made here, else what the server sent. */
    stateOf: (id: string, initial: SeenState = { seen: false, rating: null }) => marks.get(id) ?? initial,
    toggle: async (film: FilmView, current: SeenState) => {
      if (current.seen) return unmark(film, current);
      if (!(await mark(film, null))) return;
      setOffer(film.id);
      say(toastOf({ text: t.seen.marked(film.title), onUndo: () => void unmark(film, { seen: true, rating: null }) }));
    },
    rate: async (film: FilmView, rating: number) => {
      if (!(await mark(film, rating))) return;
      setOffer(null);
      say(toastOf({ text: t.seen.rated(film.title, rating) }));
      await onSettled?.(film);
    },
    skip: async (film: FilmView) => {
      setOffer(null);
      await onSettled?.(film);
    },
  };
}
