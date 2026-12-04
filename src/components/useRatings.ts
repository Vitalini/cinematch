'use client';

import { useState } from 'react';
import type { ReactionKind } from '../db/schema.ts';
import { t } from '../i18n/index.ts';
import { levelKind, RATED_KINDS, ratingLevel, type RatedKind, type RatingLevel } from '../server/rating.ts';
import { rateFilm, sendReaction } from './feedback-client.ts';
import { createSaveQueue } from './save-queue.ts';
import { toastOf, type ToastMessage } from './Toast.tsx';
import { rememberSummary, type Summary } from './visitor.ts';

/** What the latest row of a rated film stores: the kind, and a 1-10 rating in old rows. */
export interface StoredRating {
  kind: RatedKind;
  rating: number | null;
}

const isRated = (kind: ReactionKind): kind is RatedKind => (RATED_KINDS as readonly ReactionKind[]).includes(kind);

/** The stored rating of a film from its latest kind, or null when that kind rates nothing (a watchlist mark). */
export const storedRating = (kind: ReactionKind | null, rating: number | null): StoredRating | null => (kind && isRated(kind) ? { kind, rating } : null);

/** The level a stored rating shows: an old 1-10 rating shows as its band. */
export const levelOf = (s: StoredRating | null): RatingLevel | null => (s ? ratingLevel(s.kind, s.rating) : null);

/** The stored form of a level chosen now: its kind with no rating. */
export const storedLevel = (level: RatingLevel | null): StoredRating | null => (level ? { kind: levelKind(level), rating: null } : null);

type Titled = { id: string; title: string };

/**
 * The ratings of a set of film cards or tiles. A tap shows the new level at once and saves it
 * through one queue, so saves run in tap order; a failed save puts the level back and shows an
 * error. On cards (`toasts`) each save shows a status line with an undo that restores the row as it
 * was, its kind and any old 1-10 rating included. Every save keeps the profile summary for the next
 * first paint and passes it to `onSaved`.
 */
export function useRatings({
  say,
  requestIdOf,
  onSaved,
  toasts = true,
}: {
  say(m: ToastMessage): void;
  /** The pick request that brought a film's card, saved with its rating. */
  requestIdOf?(filmId: string): string | undefined;
  onSaved?(s: Summary): void;
  toasts?: boolean;
}) {
  const [shown, setShown] = useState<ReadonlyMap<string, StoredRating | null>>(new Map());
  const [queue] = useState(() => createSaveQueue<StoredRating>((id, v) => setShown((m) => new Map(m).set(id, v))));

  const valueOf = (id: string, initial: StoredRating | null) => (shown.has(id) ? shown.get(id)! : initial);

  /** Shows `next` and saves it; an old 1-10 rating goes back as a rated "seen", which the server stores by its band. */
  const save = async (film: Titled, next: StoredRating | null, before: StoredRating | null, requestId = requestIdOf?.(film.id)) => {
    const extra = requestId ? { requestId } : {};
    const failure = await queue.set(film.id, next, before, async () => {
      const summary = await (next?.rating != null ? sendReaction(film.id, 'seen', { rating: next.rating, ...extra }) : rateFilm(film.id, levelOf(next), extra));
      rememberSummary(summary);
      onSaved?.(summary);
    });
    if (failure) say(toastOf({ text: t.actions[failure], tone: 'error' }));
    return !failure;
  };

  return {
    /** The level a film shows: the last change made here, else `initial`, what the server sent. */
    levelOf: (id: string, initial: StoredRating | null = null) => levelOf(valueOf(id, initial)),
    rate: async (film: Titled, level: RatingLevel | null, initial: StoredRating | null = null) => {
      const before = valueOf(film.id, initial);
      const next = storedLevel(level);
      const requestId = requestIdOf?.(film.id);
      if (!(await save(film, next, before, requestId)) || !toasts) return;
      say(
        toastOf({
          text: level ? t.rating.saved(film.title, t.rating[level]) : t.rating.cleared(film.title),
          onUndo: () => void save(film, before, next, requestId).then((ok) => ok && say(toastOf({ text: t.actions.undoneOnly }))),
        }),
      );
    },
    /** How many films show a level: those changed here and those in `initial` that were not. */
    countRated: (initial: ReadonlyMap<string, StoredRating | null>) => [...new Set([...initial.keys(), ...shown.keys()])].filter((id) => valueOf(id, initial.get(id) ?? null) != null).length,
    settled: queue.settled,
  };
}
