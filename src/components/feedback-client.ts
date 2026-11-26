import type { CardReaction, ListName, Lists } from '../server/reactions.ts';
import type { SeriesEntry } from '../server/series.ts';
import { api } from './api-client.ts';

export type { CardReaction, ListEntry, ListName, Lists } from '../server/reactions.ts';

/** Sends one reaction to a film; the server rebuilds the taste profile before it answers. */
export const sendReaction = (filmId: string, kind: CardReaction, extra: { rating?: number; requestId?: string } = {}) =>
  api('/api/v1/reactions', { method: 'POST', body: { filmId, kind, ...extra } });

/** Takes a film off one list. */
export const removeFromList = (filmId: string, list: ListName) => api('/api/v1/reactions', { method: 'DELETE', body: { filmId, list } });

/** The film lists and the watched series. */
export type ProfileListsData = Lists & { series: SeriesEntry[] };
export const fetchLists = (signal?: AbortSignal) => api<ProfileListsData>('/api/v1/profile/lists', { signal });

/** The list a reaction puts a film on, for its undo. */
export const LIST_OF: Record<CardReaction, ListName> = {
  watchlist: 'watchlist',
  seen: 'history',
  love: 'history',
  dislike: 'history',
  hide: 'hidden',
  not_this: 'not_this',
};

export const RATINGS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
