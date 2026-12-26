import type { ReactionKind } from '../db/schema.ts';
import { t } from '../i18n/index.ts';
import { levelKind, SEEN_KINDS, type RatingLevel, type SeenKind, type StoredRating } from '../server/rating.ts';
import type { TitleState } from '../server/reactions.ts';
import { newTapId, sendMark, undoTap, type MarkAnswer, type MarkRequest } from './feedback-client.ts';
import { messageOf, type CardMessage } from './InlineMessage.tsx';
import type { SaveQueue } from './save-queue.ts';
import { rememberSummary, type Summary } from './visitor.ts';

/** The two marks of a film: its rating or "Seen it", and its place on My list. */
export interface FilmMarks {
  rating: StoredRating | null;
  onList: boolean;
}
export const NO_MARKS: FilmMarks = { rating: null, onList: false };

const isSeen = (kind: ReactionKind): kind is SeenKind => (SEEN_KINDS as readonly ReactionKind[]).includes(kind);

/** The stored rating of a film from its latest kind, or null when that kind does not mark it as seen (a watchlist mark). */
export const storedRating = (kind: ReactionKind | null, rating: number | null): StoredRating | null => (kind && isSeen(kind) ? { kind, rating } : null);

/** The marks in an answer of the server. */
export const marksOf = ({ seenKind, rating, onList }: TitleState): FilmMarks => ({ rating: storedRating(seenKind, rating), onList });

/** What a film shows from the tap until the server answers. A new rating ends the list mark. */
const shownAfter = (now: FilmMarks, mark: MarkRequest): FilmMarks => {
  if ('list' in mark) return mark.list === 'history' ? { ...now, rating: null } : mark.list === 'watchlist' ? { ...now, onList: false } : now;
  if (mark.kind === 'watchlist') return { ...now, onList: true };
  return isSeen(mark.kind) ? { rating: { kind: mark.kind, rating: null }, onList: false } : now;
};

type Titled = { id: string; title: string };

interface TapOptions {
  /** What the server sent for the film; no marks when left out. */
  initial?: FilmMarks;
  /** Said once the tap is saved; nothing is said without it. */
  text?: string;
  /** False for a tap that its own button takes back. */
  undo?: boolean;
  /** Called when the tap is saved, and with false when it is taken back. */
  done?(stands: boolean): void;
}

/** One tap on a film. Sent again after a failure it keeps its id, so the server does it once. */
export interface FilmTap extends TapOptions {
  readonly id: string;
  readonly film: Titled;
  readonly mark: MarkRequest;
  readonly initial: FilmMarks;
  /** The rating the film showed at the tap. */
  readonly saw: StoredRating | null;
  /** The marks before the tap was saved. */
  before: FilmMarks;
}

export interface FilmTapsOptions {
  say(m: CardMessage, filmId: string): void;
  /** The pick request that brought a film's card, saved with its marks. */
  requestIdOf?(filmId: string): string | undefined;
  onSaved?(s: Summary): void;
  /** A change is saved: the marks a film had on the server, and those it has now. */
  onChanged?(filmId: string, from: FilmMarks, to: FilmMarks): void;
}

/** What the taps of one screen share between renders. */
export interface FilmTapsState {
  queue: SaveQueue<FilmMarks>;
  /** The saved or waiting taps of each film that can still be taken back. */
  standing: Map<string, FilmTap[]>;
}

/**
 * The taps on a set of film cards or rows. One rule holds for each of them, whatever it marks: it
 * shows at once, waits in one queue behind the earlier taps, and then the film shows the marks the
 * server answers. The Undo takes back what that tap did and nothing else. A failed tap puts the film
 * back to its saved marks and can be sent again.
 */
export function filmTaps({ queue, standing }: FilmTapsState, marks: (id: string, initial: FilmMarks) => FilmMarks, { say, requestIdOf, onSaved, onChanged }: FilmTapsOptions) {
  const tapsOn = (id: string) => standing.get(id) ?? [];
  const drop = (tap: FilmTap) => standing.set(tap.film.id, tapsOn(tap.film.id).filter((other) => other !== tap));

  /** Shows `next` until the request has its turn and its answer. `request` gets the saved marks, and gives null when there is nothing to send. */
  const send = async (tap: FilmTap, next: FilmMarks | undefined, request: (saved: FilmMarks) => Promise<MarkAnswer> | null) => {
    let changed = false;
    const failure = await queue.set(tap.film.id, next, tap.initial, async (from) => {
      const sent = request(from);
      if (!sent) return from;
      const { state, changed: wrote, ...summary } = await sent;
      const to = marksOf(state);
      changed = wrote;
      onChanged?.(tap.film.id, from, to);
      rememberSummary(summary);
      onSaved?.(summary);
      return to;
    });
    return { changed, failed: failure ? messageOf({ text: t.actions[failure], tone: 'error' }) : null };
  };

  const tapOf = (film: Titled, mark: MarkRequest, { initial = NO_MARKS, ...options }: TapOptions = {}): FilmTap => {
    const requestId = 'kind' in mark ? requestIdOf?.(film.id) : undefined;
    return { ...options, id: newTapId(), film, mark: requestId ? { ...mark, requestId } : mark, initial, saw: marks(film.id, initial).rating, before: initial };
  };

  /** Saves a tap: the message of a failure, and whether it changed a mark. */
  const save = async (tap: FilmTap) => {
    const { film, mark, initial, saw } = tap;
    drop(tap);
    standing.get(film.id)!.push(tap);
    const result = await send(tap, shownAfter(marks(film.id, initial), mark), (from) => {
      tap.before = from;
      // A rating that was not saved left an older one in place: a tap that clears the first must not delete the second.
      if ('list' in mark && mark.list === 'history' && (from.rating?.kind !== saw?.kind || from.rating?.rating !== saw?.rating)) return null;
      return sendMark(film.id, mark, tap.id);
    });
    if (!result.changed) drop(tap);
    return result;
  };
  /** Takes a saved tap back: the message of a failure. */
  const takeBack = async (tap: FilmTap) => {
    // Under a later tap the film keeps what it shows until the server answers.
    const last = tapsOn(tap.film.id).at(-1) === tap;
    drop(tap);
    return (await send(tap, last ? tap.before : undefined, () => undoTap(tap.id))).failed;
  };

  const offer = (tap: FilmTap) => tap.text && say(messageOf({ text: tap.text, onUndo: tap.undo === false ? undefined : () => void undo(tap) }), tap.film.id);
  const undo = (tap: FilmTap) => {
    if (!tapsOn(tap.film.id).includes(tap)) return;
    const under = tapsOn(tap.film.id).findLast((other) => other !== tap);
    const run = async (): Promise<unknown> => {
      const failed = await takeBack(tap);
      if (failed) return say({ ...failed, onRetry: () => void run() }, tap.film.id);
      tap.done?.(false);
      // Under a rating stands the "Seen it" that opened it: its own Undo is offered again.
      if (under && 'kind' in under.mark && under.mark.kind === 'watched' && tapsOn(tap.film.id).at(-1) === under) return offer(under);
      return say(messageOf({ text: t.actions.undoneOnly }), tap.film.id);
    };
    void run();
  };
  const perform = async (tap: FilmTap): Promise<void> => {
    const { failed, changed } = await save(tap);
    if (failed) return say({ ...failed, onRetry: () => void perform(tap) }, tap.film.id);
    tap.done?.(true);
    if (changed) offer(tap);
  };

  return {
    tapOf,
    save,
    takeBack,
    /** Saves one mark of a film, and says it with an Undo. */
    mark: (film: Titled, mark: MarkRequest, options?: TapOptions) => perform(tapOf(film, mark, options)),
  };
}

/** The mark that saves a level, or clears the rating with null: the film is unseen again, and stays on the list when it is there. */
export const ratingMark = (level: RatingLevel | null): MarkRequest => (level ? { kind: levelKind(level) } : { list: 'history' });
