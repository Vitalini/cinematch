import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { profileTaste, reaction, recommendationLog, type ReactionKind } from '../db/schema.ts';
import { textArray, vectorLiteral } from './candidates.ts';
import { filmViews, type FilmView } from './films.ts';
import { LIKED_RATING } from './build-profile.ts';
import { loadProfile } from './profile.ts';
import type { TitleMark } from './reason-line.ts';

const qid = z.string().regex(/^Q\d+$/, 'expected a Wikidata QID');

/** Reactions a card or a list can send. Onboarding marks go through `/api/v1/onboarding`. */
export const CARD_REACTIONS = ['watchlist', 'seen', 'not_this', 'hide', 'love', 'dislike'] as const satisfies readonly ReactionKind[];
export type CardReaction = (typeof CARD_REACTIONS)[number];

/** The lists a profile keeps. `history` holds every film the profile has seen, loved or disliked. */
export const LISTS = ['watchlist', 'history', 'hidden', 'not_this'] as const;
export type ListName = (typeof LISTS)[number];

/** The latest reaction kinds that put a film on each list. */
const LIST_KINDS: Record<ListName, readonly ReactionKind[]> = {
  watchlist: ['watchlist'],
  history: ['seen', 'love', 'dislike'],
  hidden: ['hide'],
  not_this: ['not_this'],
};

export const reactionBody = z
  .object({
    filmId: qid,
    kind: z.enum(CARD_REACTIONS),
    /** A 1-10 rating; only "seen" takes one. */
    rating: z.number().int().min(1).max(10).optional(),
    /** The recommendation the card came from, when it came from one. */
    requestId: z.uuid().optional(),
  })
  .strict()
  .refine((b) => b.rating == null || b.kind === 'seen', { message: 'only "seen" takes a rating', path: ['rating'] });
export type ReactionBody = z.infer<typeof reactionBody>;

/** Removing a film from a list deletes the reactions that put it there; the latest one left wins. */
export const removeBody = z.object({ filmId: qid, list: z.enum(LISTS) }).strict();
export type RemoveBody = z.infer<typeof removeBody>;

/** Rewrites `profile_taste` from the reactions, so the stored vector never lags behind them. */
export async function rebuildTaste(db: Db, profileId: string): Promise<void> {
  const p = await loadProfile(db, profileId);
  const taste = p.taste ? sql`${vectorLiteral(p.taste)}::vector` : null;
  await db
    .insert(profileTaste)
    .values({ profileId, taste, nRated: p.ratedCount })
    .onConflictDoUpdate({ target: profileTaste.profileId, set: { taste, nRated: p.ratedCount, updatedAt: sql`now()` } });
}

/** A "seen" film rated LIKED_RATING or more is stored as loved, with its rating. */
export const storedKind = (body: Pick<ReactionBody, 'kind' | 'rating'>): CardReaction => (body.kind === 'seen' && (body.rating ?? 0) >= LIKED_RATING ? 'love' : body.kind);

/** Stores one reaction and rebuilds the taste vector. */
export async function addReaction(db: Db, profileId: string, body: ReactionBody): Promise<void> {
  await db.insert(reaction).values({ profileId, filmId: body.filmId, kind: storedKind(body), rating: body.rating ?? null, requestId: body.requestId ?? null });
  await rebuildTaste(db, profileId);
}

/** Takes a film off one list and rebuilds the taste vector. */
export async function removeFromList(db: Db, profileId: string, body: RemoveBody): Promise<void> {
  await db.delete(reaction).where(and(eq(reaction.profileId, profileId), eq(reaction.filmId, body.filmId), inArray(reaction.kind, [...LIST_KINDS[body.list]])));
  await rebuildTaste(db, profileId);
}

/** The line of a card, and the film title in it. */
export interface SavedLine {
  why: string;
  whyTitle?: TitleMark;
}

/** The lines a logged request showed, by film id. A line that says one of the viewer's own answers is not in it. */
export type LoggedLines = Record<string, SavedLine>;

export interface ListEntry extends Partial<SavedLine> {
  film: FilmView;
  kind: ReactionKind;
  rating: number | null;
  /** ISO time of the reaction. */
  at: string;
  /** The request a saved film came from, so an undo can put it back with its line. */
  requestId?: string;
}

export type Lists = Record<ListName, ListEntry[]>;

type LatestRow = { film_id: string; kind: ReactionKind; rating: number | null; at: string; request_id: string | null };

/** The latest reaction per film of a profile (of `filmIds` when given), the newest first. */
export async function latestReactions(db: Db, profileId: string, filmIds?: readonly string[]): Promise<LatestRow[]> {
  const only = filmIds ? sql`and film_id = any(${textArray(filmIds)})` : sql``;
  const res = await db.execute<LatestRow>(sql`
    select film_id, kind, rating, at, request_id from (
      select distinct on (film_id) film_id, kind, rating, created_at as at, request_id, id from reaction
      where profile_id = ${profileId} ${only}
      order by film_id, created_at desc, id desc
    ) latest
    order by at desc, id desc`);
  return res.rows;
}

/** The reaction kinds that mark a film as seen. */
export type SeenKind = Extract<CardReaction, 'seen' | 'love' | 'dislike'>;

export interface TitleState {
  seen: boolean;
  /** The rating of a seen film, or null. */
  rating: number | null;
  /** The kind that marks it seen, so an undo can put a love or a dislike back as it was. */
  seenKind: SeenKind | null;
  onList: boolean;
}

/** Seen, rating and watchlist state of each film in `filmIds`, from the latest reaction per film. */
export async function titleStates(db: Db, profileId: string, filmIds: readonly string[]): Promise<Map<string, TitleState>> {
  const rows = filmIds.length ? await latestReactions(db, profileId, filmIds) : [];
  const latest = new Map(rows.map((r) => [r.film_id, r]));
  return new Map(
    filmIds.map((id) => {
      const r = latest.get(id);
      const seen = r != null && LIST_KINDS.history.includes(r.kind);
      return [id, { seen, rating: seen ? r.rating : null, seenKind: seen ? (r.kind as SeenKind) : null, onList: r?.kind === 'watchlist' }];
    }),
  );
}

/** The card lines of the requests in `requestIds`, by request id; only of this profile. */
async function loggedLines(db: Db, profileId: string, requestIds: readonly string[]): Promise<Map<string, LoggedLines>> {
  if (requestIds.length === 0) return new Map();
  const rows = await db
    .select({ id: recommendationLog.id, lines: sql<LoggedLines | null>`${recommendationLog.request}->'lines'` })
    .from(recommendationLog)
    .where(and(eq(recommendationLog.profileId, profileId), inArray(recommendationLog.id, [...requestIds])));
  return new Map(rows.flatMap((r) => (r.lines ? [[r.id, r.lines]] : [])));
}

/**
 * The profile's lists from the latest reaction per film, the newest first. A saved film
 * carries the line of the card it was saved from. Without `titledLines` a line that names a film
 * is left out: a line saved before a year of birth can name a film the age rule refuses now.
 */
export async function profileLists(db: Db, profileId: string, { titledLines = true } = {}): Promise<Lists> {
  const rows = await latestReactions(db, profileId);
  const views = new Map((await filmViews(db, rows.map((r) => r.film_id))).map((v) => [v.id, v]));
  const lines = await loggedLines(db, profileId, [...new Set(rows.flatMap((r) => (r.kind === 'watchlist' && r.request_id ? [r.request_id] : [])))]);
  const lists: Lists = { watchlist: [], history: [], hidden: [], not_this: [] };
  for (const r of rows) {
    const film = views.get(r.film_id);
    const list = LISTS.find((l) => LIST_KINDS[l].includes(r.kind));
    if (!film || !list) continue;
    const line = r.request_id ? lines.get(r.request_id)?.[film.id] : undefined;
    const saved = list === 'watchlist' && r.request_id ? { requestId: r.request_id, ...((titledLines || !line?.whyTitle) && line) } : {};
    lists[list].push({ film, kind: r.kind, rating: r.rating, at: new Date(r.at).toISOString(), ...saved });
  }
  return lists;
}
