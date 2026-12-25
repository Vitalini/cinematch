import type { CardReaction, ListName, Lists } from '../server/reactions.ts';
import { levelKind, type RatingLevel, type StoredRating } from '../server/rating.ts';
import type { SeriesEntry } from '../server/series.ts';
import { api } from './api-client.ts';
import type { Summary } from './visitor.ts';

export type { CardReaction, ListEntry, ListName, Lists } from '../server/reactions.ts';

/** The answer to a saved reaction: the summary, and the row that its Undo takes back. */
export type SavedReaction = Summary & { reactionId: number };
/** The answer to a rating or a "Seen it": a cleared rating has no row, and `kept` is the mark that "Seen it" found and left. */
export type MarkAnswer = Summary & { reactionId?: number; kept?: StoredRating };
type Extra = { requestId?: string; /** Puts a rating back under the list mark. */ keepList?: boolean };

/** Sends one reaction to a film; the server rebuilds the taste profile. */
export const sendReaction = (filmId: string, kind: Exclude<CardReaction, 'watched'>, extra: Extra & { rating?: number } = {}) =>
  api<SavedReaction>('/api/v1/reactions', { method: 'POST', body: { filmId, kind, ...extra } });

/** Marks a film as seen without a rating; on a film that is marked already it writes nothing. */
export const markSeen = (filmId: string, extra: Extra = {}) => api<MarkAnswer>('/api/v1/reactions', { method: 'POST', body: { filmId, kind: 'watched' satisfies CardReaction, ...extra } });

/** Undo: takes back one saved reaction; the marks that were there before it stay. */
export const undoReaction = (reactionId: number) => api<Summary>('/api/v1/reactions', { method: 'DELETE', body: { reactionId } });

/** Takes a film off one list. */
export const removeFromList = (filmId: string, list: ListName) => api<Summary>('/api/v1/reactions', { method: 'DELETE', body: { filmId, list } });

/** The request that saves a rating, or clears it with null: the film is unseen again and a watchlist mark under it comes back. */
export const ratingRequest = (filmId: string, level: RatingLevel | null, extra: Extra = {}) =>
  level ? { method: 'POST' as const, body: { filmId, kind: levelKind(level), ...extra } } : { method: 'DELETE' as const, body: { filmId, list: 'history' as const } };

/** Saves or clears the rating of a film. */
export const rateFilm = (filmId: string, level: RatingLevel | null, extra: Extra = {}) => api<MarkAnswer>('/api/v1/reactions', ratingRequest(filmId, level, extra));

/** The film lists and the watched series. */
export type ProfileListsData = Lists & { series: SeriesEntry[] };
export const fetchLists = (signal?: AbortSignal, timeoutMs?: number) => api<ProfileListsData>('/api/v1/profile/lists', { signal, timeoutMs });
