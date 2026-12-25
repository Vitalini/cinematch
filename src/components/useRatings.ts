'use client';

import { useRef, useState } from 'react';
import type { ReactionKind } from '../db/schema.ts';
import { t } from '../i18n/index.ts';
import { levelKind, ratingLevel, SEEN_KINDS, type RatingLevel, type SeenKind, type StoredRating } from '../server/rating.ts';
import { markSeen, rateFilm, sendReaction, undoReaction, type MarkAnswer } from './feedback-client.ts';
import { createSaveQueue } from './save-queue.ts';
import { messageOf, type CardMessage } from './InlineMessage.tsx';
import { rememberSummary, type Summary } from './visitor.ts';

export type { StoredRating } from '../server/rating.ts';

const isSeen = (kind: ReactionKind): kind is SeenKind => (SEEN_KINDS as readonly ReactionKind[]).includes(kind);
/** The mark of a film seen and not rated. */
const SEEN: StoredRating = { kind: 'watched', rating: null };

/** The stored rating of a film from its latest kind, or null when that kind does not mark it as seen (a watchlist mark). */
export const storedRating = (kind: ReactionKind | null, rating: number | null): StoredRating | null => (kind && isSeen(kind) ? { kind, rating } : null);

/** The level a stored rating shows: an old 1-10 rating shows as its band, and a film seen without a rating has none. */
export const levelOf = (s: StoredRating | null): RatingLevel | null => (s ? ratingLevel(s.kind, s.rating) : null);

/** The stored form of a level chosen now: its kind with no rating. */
export const storedLevel = (level: RatingLevel | null): StoredRating | null => (level ? { kind: levelKind(level), rating: null } : null);

/** Saves a mark as it was stored, or clears it with null. An old 1-10 rating goes as a rated "seen", which the server stores by its band. */
const store = (filmId: string, s: StoredRating | null, extra: { requestId?: string; keepList?: boolean }): Promise<MarkAnswer> => {
  if (s?.kind === 'watched') return markSeen(filmId, extra);
  return s?.rating != null ? sendReaction(filmId, 'seen', { rating: s.rating, ...extra }) : rateFilm(filmId, levelOf(s), extra);
};

/** What a film shows after a change made here. */
interface Shown {
  rating: StoredRating | null;
  /** A rating or a "Seen it" made here ended the list mark, which is still stored under it. */
  listEnded: boolean;
}

type Titled = { id: string; title: string };

/**
 * The ratings of a set of film cards or rows. A tap shows the new level at once and saves it
 * through one queue, so saves run in tap order; a failed save puts the level back and shows an
 * error that can send it again. Where `confirms` allows it, a save says so (`savedText`, else the film and
 * its level) with an undo: it takes back the one row the tap wrote, or puts a cleared rating back as it was, any old
 * 1-10 rating included, under a list mark that stays. "Seen it" goes the same way; when the server finds the film
 * marked already, the film shows that mark and nothing is said. Every save keeps the profile summary for the next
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
  /** The "Seen it" of each film, whose Undo is offered again once a rating over it is taken back. */
  const marks = useRef(new Map<string, { tap: number; offer(): void }>());

  const shownOf = (id: string, rating: StoredRating | null): Shown => shown.get(id) ?? { rating, listEnded: false };

  /** Shows `next` and runs `send`: the message of a failure, or what the server wrote or kept. */
  const save = async (film: Titled, next: Shown, before: Shown, send: () => Promise<MarkAnswer>) => {
    let done: Pick<MarkAnswer, 'reactionId' | 'kept'> = {};
    const failure = await queue.set(film.id, next, before, async (from) => {
      const { reactionId, kept, ...summary } = await send();
      done = { reactionId, kept };
      if (!kept) onChanged?.(film.id, from.rating, next.rating, next.listEnded);
      rememberSummary(summary);
      onSaved?.(summary);
    });
    if (done.kept) queue.amend(film.id, () => ({ rating: done.kept!, listEnded: before.listEnded }));
    return { ...done, failed: failure ? messageOf({ text: t.actions[failure], tone: 'error' }) : null };
  };

  /** `listed` tells that the film stood on the list, which a mark ends and a cleared one does not. */
  const change = async (film: Titled, to: StoredRating | null, text: string, initial: StoredRating | null, listed: boolean): Promise<void> => {
    const tap = (taps.current.get(film.id) ?? 0) + 1;
    taps.current.set(film.id, tap);
    const before = shownOf(film.id, initial);
    const next: Shown = { rating: to, listEnded: to != null };
    const requestId = requestIdOf?.(film.id);
    const { failed, reactionId, kept } = await save(film, next, before, () => store(film.id, to, { requestId }));
    if (failed) return say({ ...failed, onRetry: () => void change(film, to, text, initial, listed) }, film.id);
    if (kept || !confirms(film.id)) return;
    const takeBack = () => (reactionId != null ? undoReaction(reactionId) : store(film.id, before.rating, { requestId, ...(listed && !before.listEnded && { keepList: true }) }));
    const undo = async () => {
      if (taps.current.get(film.id) !== tap) return;
      const { failed } = await save(film, before, next, takeBack);
      if (failed) return say({ ...failed, onRetry: () => void undo() }, film.id);
      const mark = marks.current.get(film.id);
      if (!mark || before.rating?.kind !== 'watched') return say(messageOf({ text: t.actions.undoneOnly }), film.id);
      taps.current.set(film.id, mark.tap);
      mark.offer();
    };
    const offer = () => say(messageOf({ text, onUndo: () => void undo() }), film.id);
    if (to?.kind === 'watched') marks.current.set(film.id, { tap, offer });
    else if (!to) marks.current.delete(film.id);
    offer();
  };
  const rate = (film: Titled, level: RatingLevel | null, initial: StoredRating | null = null, listed = false): Promise<void> =>
    change(film, storedLevel(level), level ? (savedText ?? t.rating.saved(film.title, t.rating[level])) : (clearedText ?? t.rating.cleared(film.title)), initial, listed);
  /** "Seen it" on a film with no such mark: it is saved at once, and a rating can follow. */
  const see = (film: Titled, initial: StoredRating | null = null, listed = false): Promise<void> => change(film, SEEN, t.rating.seen, initial, listed);

  return {
    /** The level a film shows: the last change made here, else `initial`, what the server sent. */
    levelOf: (id: string, initial: StoredRating | null = null) => levelOf(shownOf(id, initial).rating),
    /** The film is marked as seen, rated or not. */
    seen: (id: string, initial: StoredRating | null = null): boolean => shownOf(id, initial).rating != null,
    /** A rating or a "Seen it" made here took the film off the list. */
    listEnded: (id: string): boolean => shownOf(id, null).listEnded,
    /** The list mark of a film was saved or taken back elsewhere: a new one stands over the rating. */
    setListEnded: (id: string, listEnded: boolean) => queue.amend(id, (v) => ({ ...v, listEnded })),
    rate,
    see,
    /** The levels shown now: of the films changed here, and of those in `initial` that were not. */
    levels: (initial: ReadonlyMap<string, StoredRating | null>): RatingLevel[] =>
      [...new Set([...initial.keys(), ...shown.keys()])].flatMap((id) => levelOf(shownOf(id, initial.get(id) ?? null).rating) ?? []),
    settled: queue.settled,
  };
}
