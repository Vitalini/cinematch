import type { CardReaction, ListName, Lists } from '../server/reactions.ts';
import { levelKind, type RatingLevel } from '../server/rating.ts';
import type { SeriesEntry } from '../server/series.ts';
import { api } from './api-client.ts';
import type { Summary } from './visitor.ts';

export type { CardReaction, ListEntry, ListName, Lists } from '../server/reactions.ts';

/** Sends one reaction to a film; the server rebuilds the taste profile and answers the summary. */
export const sendReaction = (filmId: string, kind: CardReaction, extra: { rating?: number; requestId?: string } = {}) =>
  api<Summary>('/api/v1/reactions', { method: 'POST', body: { filmId, kind, ...extra } });

/** Takes a film off one list. */
export const removeFromList = (filmId: string, list: ListName) => api<Summary>('/api/v1/reactions', { method: 'DELETE', body: { filmId, list } });

/** The request that saves a rating, or clears it with null: the film is unseen again and a watchlist mark under it comes back. */
export const ratingRequest = (filmId: string, level: RatingLevel | null, extra: { requestId?: string } = {}) =>
  level ? { method: 'POST' as const, body: { filmId, kind: levelKind(level), ...extra } } : { method: 'DELETE' as const, body: { filmId, list: 'history' as const } };

/** Saves or clears the rating of a film. */
export const rateFilm = (filmId: string, level: RatingLevel | null, extra: { requestId?: string } = {}) => api<Summary>('/api/v1/reactions', ratingRequest(filmId, level, extra));

/** The film lists and the watched series. */
export type ProfileListsData = Lists & { series: SeriesEntry[] };
export const fetchLists = (signal?: AbortSignal, timeoutMs?: number) => api<ProfileListsData>('/api/v1/profile/lists', { signal, timeoutMs });

/** The list a reaction puts a film on, for its undo. */
export const LIST_OF: Record<CardReaction, ListName> = {
  watchlist: 'watchlist',
  seen: 'history',
  love: 'history',
  dislike: 'history',
  hide: 'hidden',
  not_this: 'not_this',
};
