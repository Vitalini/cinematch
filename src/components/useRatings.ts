'use client';

import { useState } from 'react';
import type { ReactionKind } from '../db/schema.ts';
import { t } from '../i18n/index.ts';
import { levelKind, RATED_KINDS, ratingLevel, type RatedKind, type RatingLevel } from '../server/rating.ts';
import { assertNotDeletedSince } from './api-client.ts';
import { rateFilm, sendReaction } from './feedback-client.ts';
import { createSaveQueue } from './save-queue.ts';
import { messageOf, type CardMessage } from './InlineMessage.tsx';
import { lastDeletion, rememberSummary, type Summary } from './visitor.ts';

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
 * The ratings of a set of film cards or rows. A tap shows the new level at once and saves it
 * through one queue, so saves run in tap order; a failed save puts the level back and shows an
 * error that can send it again. Where `confirms` allows it, a save says so (`savedText`, else the film and
 * its level) with an undo that restores the row as it was, its kind and any old 1-10 rating included, and the list
 * mark over the old rating (`relist`). Every save keeps the profile summary for the next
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
  /** A save changed the stored rating of a film. */
  onChanged?(filmId: string, from: StoredRating | null, to: StoredRating | null): void;
  /** Which films get a message with Undo after a save; every film when left out. */
  confirms?(filmId: string): boolean;
  savedText?: string;
  /** Said when a rating is taken away, else the film and its history. */
  clearedText?: string;
}) {
  const [shown, setShown] = useState<ReadonlyMap<string, StoredRating | null>>(new Map());
  const [queue] = useState(() => createSaveQueue<StoredRating>((id, v) => setShown((m) => new Map(m).set(id, v))));

  const valueOf = (id: string, initial: StoredRating | null) => (shown.has(id) ? shown.get(id)! : initial);

  /** Shows `next` and saves it, answering the message of a failure; an old 1-10 rating goes back as a rated "seen", which the server stores by its band. */
  const save = async (film: Titled, next: StoredRating | null, before: StoredRating | null, requestId = requestIdOf?.(film.id), relist?: () => void) => {
    const extra = requestId ? { requestId } : {};
    const deletion = lastDeletion();
    const failure = await queue.set(film.id, next, before, async (from) => {
      let summary = await (next?.rating != null ? sendReaction(film.id, 'seen', { rating: next.rating, ...extra }) : rateFilm(film.id, levelOf(next), extra));
      // Without an old rating the mark is still stored under the one that went, with its date and its line.
      if (relist && next) {
        // One tap saves twice: a deletion between the two must not start a new profile.
        assertNotDeletedSince(deletion);
        summary = await sendReaction(film.id, 'watchlist', extra);
      }
      onChanged?.(film.id, from, next);
      // The mark must not hide a rating chosen meanwhile.
      if (!queue.waits(film.id)) relist?.();
      rememberSummary(summary);
      onSaved?.(summary);
    });
    return failure ? messageOf({ text: t.actions[failure], tone: 'error' }) : null;
  };

  /** `relist` is there when the film is on the list, which a rating ends: Undo puts the mark back, then calls it. */
  const rate = async (film: Titled, level: RatingLevel | null, initial: StoredRating | null = null, relist?: () => void): Promise<void> => {
    const before = valueOf(film.id, initial);
    const next = storedLevel(level);
    const requestId = requestIdOf?.(film.id);
    const failed = await save(film, next, before, requestId);
    if (failed) return say({ ...failed, onRetry: () => void rate(film, level, initial, relist) }, film.id);
    if (!confirms(film.id)) return;
    const undo = async () => {
      const kept = await save(film, before, next, requestId, relist);
      say(kept ? { ...kept, onRetry: () => void undo() } : messageOf({ text: t.actions.undoneOnly }), film.id);
    };
    say(messageOf({ text: level ? (savedText ?? t.rating.saved(film.title, t.rating[level])) : (clearedText ?? t.rating.cleared(film.title)), onUndo: () => void undo() }), film.id);
  };

  return {
    /** The level a film shows: the last change made here, else `initial`, what the server sent. */
    levelOf: (id: string, initial: StoredRating | null = null) => levelOf(valueOf(id, initial)),
    rate,
    /** The levels shown now: of the films changed here, and of those in `initial` that were not. */
    levels: (initial: ReadonlyMap<string, StoredRating | null>): RatingLevel[] =>
      [...new Set([...initial.keys(), ...shown.keys()])].flatMap((id) => levelOf(valueOf(id, initial.get(id) ?? null)) ?? []),
    settled: queue.settled,
  };
}
