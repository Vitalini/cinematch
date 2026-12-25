import type { CardReaction, ListName, Lists, TitleState } from '../server/reactions.ts';
import type { SeriesEntry } from '../server/series.ts';
import { api } from './api-client.ts';
import type { Summary } from './visitor.ts';

export type { ListEntry, ListName, Lists } from '../server/reactions.ts';

/** The answer to every change of a film's marks: the summary, the marks it has now, and false in `changed` when there was nothing to do. */
export type MarkAnswer = Summary & { state: TitleState; changed: boolean };
/** A reaction to a film, or the list that it leaves. */
export type MarkRequest = { kind: CardReaction; requestId?: string } | { list: ListName };

/** Names one tap for the server. `crypto.randomUUID` is missing on a plain HTTP address of the home network. */
export const newTapId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** Sends one change of a film's marks; the server rebuilds the taste profile. The same `tapId` sent again is done once. */
export const sendMark = (filmId: string, mark: MarkRequest, tapId?: string) =>
  api<MarkAnswer>('/api/v1/reactions', { method: 'list' in mark ? 'DELETE' : 'POST', body: { filmId, ...mark, tapId } });

/** Undo: takes back what one tap did, and nothing else. */
export const undoTap = (tapId: string) => api<MarkAnswer>('/api/v1/reactions', { method: 'DELETE', body: { undo: tapId } });

/** The film lists and the watched series. */
export type ProfileListsData = Lists & { series: SeriesEntry[] };
export const fetchLists = (signal?: AbortSignal, timeoutMs?: number) => api<ProfileListsData>('/api/v1/profile/lists', { signal, timeoutMs });
