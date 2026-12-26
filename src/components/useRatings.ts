'use client';

import { useState } from 'react';
import { t } from '../i18n/index.ts';
import { ratingLevel, type RatingLevel, type StoredRating } from '../server/rating.ts';
import { filmTaps, NO_MARKS, ratingMark, type FilmMarks, type FilmTapsOptions, type FilmTapsState } from './film-taps.ts';
import { createSaveQueue } from './save-queue.ts';

export { storedRating, type FilmMarks } from './film-taps.ts';
export type { StoredRating } from '../server/rating.ts';

/** The level a stored rating shows: an old 1-10 rating shows as its band, and a film seen without a rating has none. */
export const levelOf = (s: StoredRating | null): RatingLevel | null => (s ? ratingLevel(s.kind, s.rating) : null);

type Titled = { id: string; title: string };

/** The marks changed on a page and the queue of their saves. Two lists of the page that share it show the same marks of a film. */
export function usePageMarks() {
  const [shown, setShown] = useState<ReadonlyMap<string, FilmMarks>>(new Map());
  const [state] = useState<FilmTapsState>(() => ({ queue: createSaveQueue((id, v) => setShown((m) => new Map(m).set(id, v))), standing: new Map() }));
  /** Before the server is read again: only the films with a save on its way keep their marks. */
  const forget = () => {
    const known = state.queue.forget();
    setShown((m) => new Map([...m].filter(([id]) => !known.has(id))));
  };
  return { shown, state, forget };
}
export type PageMarks = ReturnType<typeof usePageMarks>;

/** The marks of a set of film cards or rows, and the taps that change them (`filmTaps`). `initial` is what the server sent for a film. */
export function useRatings({
  page,
  confirms = () => true,
  savedText,
  clearedText,
  ...options
}: FilmTapsOptions & {
  /** The marks that this list shares with others; its own when left out. */
  page?: PageMarks;
  /** Which films get a message with Undo after a rating; every film when left out. */
  confirms?(filmId: string): boolean;
  /** Said when a rating is saved, else the film and its level. */
  savedText?: string;
  /** Said when a rating is taken away, else the film and its history. */
  clearedText?: string;
}) {
  const own = usePageMarks();
  const { shown, state } = page ?? own;
  /** The marks a film shows: the last change made here, else what the server sent. */
  const marksOf = (id: string, initial: FilmMarks = NO_MARKS): FilmMarks => shown.get(id) ?? initial;
  const taps = filmTaps(state, marksOf, options);

  return {
    ...taps,
    marksOf,
    levelOf: (id: string, initial?: FilmMarks) => levelOf(marksOf(id, initial).rating),
    rate: (film: Titled, level: RatingLevel | null, initial?: FilmMarks): Promise<void> => {
      const text = level ? (savedText ?? t.rating.saved(film.title, t.rating[level])) : (clearedText ?? t.rating.cleared(film.title));
      return taps.mark(film, ratingMark(level), { initial, text: confirms(film.id) ? text : undefined });
    },
    /** "Seen it" on a film with no such mark: it is saved at once, and a rating can follow. */
    see: (film: Titled, initial?: FilmMarks): Promise<void> => taps.mark(film, { kind: 'watched' }, { initial, text: t.rating.seen }),
    /** The levels shown now: of the films changed here, and of those in `initial` that were not. */
    levels: (initial: ReadonlyMap<string, FilmMarks>): RatingLevel[] => [...new Set([...initial.keys(), ...shown.keys()])].flatMap((id) => levelOf(marksOf(id, initial.get(id)).rating) ?? []),
    settled: state.queue.settled,
  };
}
