'use client';

import { useRef, useState } from 'react';
import type { ReactionKind } from '../db/schema.ts';
import { t } from '../i18n/index.ts';
import { levelKind, RATED_KINDS, ratingLevel, type RatedKind, type RatingLevel } from '../server/rating.ts';
import { rateFilm, sendReaction, undoReaction } from './feedback-client.ts';
import { createSaveQueue } from './save-queue.ts';
import { messageOf, type CardMessage } from './InlineMessage.tsx';
import { rememberSummary, type Summary } from './visitor.ts';

/** What the row of a rating stores: the kind, and a 1-10 rating in old rows. */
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

/** What a film shows after a change made here. */
interface Shown {
  rating: StoredRating | null;
  /** A rating made here ended the list mark, which is still stored under it. */
  listEnded: boolean;
}

type Titled = { id: string; title: string };

/**
 * The ratings of a set of film cards or rows. A tap shows the new level at once and saves it
 * through one queue, so saves run in tap order; a failed save puts the level back and shows an
 * error that can send it again. Where `confirms` allows it, a save says so (`savedText`, else the film and
 * its level) with an undo: it takes back the one row the tap wrote, or puts a cleared rating back as it was, any old
 * 1-10 rating included, under a list mark that stays. Every save keeps the profile summary for the next
 * first paint and passes it to `onSaved`.
 */
export function useRatings({
  say,
  requestIdOf,
  onSaved,
  onChanged,
  confirms = () => true,
  savedText,
  clearedText,
}: {
  say(m: CardMessage, filmId: string): void;
  /** The pick request that brought a film's card, saved with its rating. */
  requestIdOf?(filmId: string): string | undefined;
  onSaved?(s: Summary): void;
  /** A save changed the stored rating of a film; `listEnded` tells that the rating took it off the list. */
  onChanged?(filmId: string, from: StoredRating | null, to: StoredRating | null, listEnded: boolean): void;
  /** Which films get a message with Undo after a save; every film when left out. */
  confirms?(filmId: string): boolean;
  savedText?: string;
  /** Said when a rating is taken away, else the film and its history. */
  clearedText?: string;
}) {
  const [shown, setShown] = useState<ReadonlyMap<string, Shown>>(new Map());
  const [queue] = useState(() => createSaveQueue<Shown>((id, v) => setShown((m) => new Map(m).set(id, v))));
  /** The taps on each film: an Undo works only for the last one. */
  const taps = useRef(new Map<string, number>());

  const shownOf = (id: string, rating: StoredRating | null): Shown => shown.get(id) ?? { rating, listEnded: false };

  /** Shows `next` and runs `send`, answering the message of a failure. */
  const save = async (film: Titled, next: Shown, before: Shown, send: () => Promise<Summary>) => {
    const failure = await queue.set(film.id, next, before, async (from) => {
      const summary = await send();
      onChanged?.(film.id, from.rating, next.rating, next.listEnded);
      rememberSummary(summary);
      onSaved?.(summary);
    });
    return failure ? messageOf({ text: t.actions[failure], tone: 'error' }) : null;
  };

  /** `listed` tells that the film stood on the list, which a rating ends and a cleared rating does not. */
  const rate = async (film: Titled, level: RatingLevel | null, initial: StoredRating | null = null, listed = false): Promise<void> => {
    const tap = (taps.current.get(film.id) ?? 0) + 1;
    taps.current.set(film.id, tap);
    const before = shownOf(film.id, initial);
    const next: Shown = { rating: storedLevel(level), listEnded: level != null };
    const requestId = requestIdOf?.(film.id);
    let row: number | undefined;
    const failed = await save(film, next, before, async () => {
      const { reactionId, ...summary } = await rateFilm(film.id, level, { requestId });
      row = reactionId;
      return summary;
    });
    if (failed) return say({ ...failed, onRetry: () => void rate(film, level, initial, listed) }, film.id);
    if (!confirms(film.id)) return;
    const takeBack = () => {
      if (row != null) return undoReaction(row);
      const extra = { requestId, ...(listed && !before.listEnded && { keepList: true }) };
      // An old 1-10 rating goes back as a rated "seen", which the server stores by its band.
      return before.rating?.rating != null ? sendReaction(film.id, 'seen', { rating: before.rating.rating, ...extra }) : rateFilm(film.id, levelOf(before.rating), extra);
    };
    const undo = async () => {
      if (taps.current.get(film.id) !== tap) return;
      const kept = await save(film, before, next, takeBack);
      say(kept ? { ...kept, onRetry: () => void undo() } : messageOf({ text: t.actions.undoneOnly }), film.id);
    };
    say(messageOf({ text: level ? (savedText ?? t.rating.saved(film.title, t.rating[level])) : (clearedText ?? t.rating.cleared(film.title)), onUndo: () => void undo() }), film.id);
  };

  return {
    /** The level a film shows: the last change made here, else `initial`, what the server sent. */
    levelOf: (id: string, initial: StoredRating | null = null) => levelOf(shownOf(id, initial).rating),
    /** A rating made here took the film off the list. */
    listEnded: (id: string): boolean => shownOf(id, null).listEnded,
    /** The list mark of a film was saved or taken back elsewhere: a new one stands over the rating. */
    setListEnded: (id: string, listEnded: boolean) => queue.amend(id, (v) => ({ ...v, listEnded })),
    rate,
    /** The levels shown now: of the films changed here, and of those in `initial` that were not. */
    levels: (initial: ReadonlyMap<string, StoredRating | null>): RatingLevel[] =>
      [...new Set([...initial.keys(), ...shown.keys()])].flatMap((id) => levelOf(shownOf(id, initial.get(id) ?? null).rating) ?? []),
    settled: queue.settled,
  };
}
