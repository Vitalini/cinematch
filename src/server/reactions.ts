import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { profileTaste, reaction, recommendationLog, type ReactionKind } from '../db/schema.ts';
import { textArray, vectorLiteral } from './candidates.ts';
import { filmViews, watchOnlyOf, type FilmView } from './films.ts';
import { LIKED_RATING } from './build-profile.ts';
import { filmMarkRows } from './film-marks.ts';
import { loadProfile } from './profile.ts';
import { SEEN_KINDS, type SeenKind } from './rating.ts';
import type { TitleMark } from './reason-line.ts';

const qid = z.string().regex(/^Q\d+$/, 'expected a Wikidata QID');

/** Reactions a card or a list can send. Onboarding marks go through `/api/v1/onboarding`. */
export const CARD_REACTIONS = ['watchlist', 'seen', 'watched', 'not_this', 'hide', 'love', 'dislike'] as const satisfies readonly ReactionKind[];
export type CardReaction = (typeof CARD_REACTIONS)[number];

/** The lists a profile keeps. `history` holds every film the profile has seen, rated or not. */
export const LISTS = ['watchlist', 'history', 'hidden', 'not_this'] as const;
export type ListName = (typeof LISTS)[number];

/** The kinds that put a film on each list, from the marks that count now. */
const LIST_KINDS: Record<ListName, readonly ReactionKind[]> = {
  watchlist: ['watchlist'],
  history: SEEN_KINDS,
  hidden: ['hide'],
  not_this: ['not_this'],
};

/**
 * The id that a screen gives one tap. The same id sent again, after an answer that was lost, writes
 * nothing more, and the Undo of the tap names it.
 */
const tapId = z.string().min(8).max(64);

export const reactionBody = z
  .object({
    filmId: qid,
    kind: z.enum(CARD_REACTIONS),
    /** A 1-10 rating; only "seen" takes one. */
    rating: z.number().int().min(1).max(10).optional(),
    /** The recommendation the card came from, when it came from one. */
    requestId: z.uuid().optional(),
    tapId: tapId.optional(),
  })
  .strict()
  .refine((b) => b.rating == null || b.kind === 'seen', { message: 'only "seen" takes a rating', path: ['rating'] });
export type ReactionBody = z.infer<typeof reactionBody>;

const listRemoval = z.object({ filmId: qid, list: z.enum(LISTS), tapId: tapId.optional() }).strict();
/** Removing a film from a list deletes all reactions that put it there; `undo` takes back what one tap did. */
export const removeBody = z.union([listRemoval, z.object({ undo: tapId }).strict()]);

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

/** What one tap did to the log: the row it wrote, or the rows it deleted. Both are empty when there was nothing to do. */
export interface TapWork {
  filmId: string;
  added: number | null;
  /** `at` is the time as the database holds it: a `Date` would lose its microseconds. */
  removed: Array<Pick<typeof reaction.$inferSelect, 'id' | 'kind' | 'rating' | 'requestId'> & { at: string }>;
}

/**
 * Stores one reaction and rebuilds the taste vector. `watched` says less than a rating, so it writes
 * nothing on a film that is already marked as seen: it would hide the rating and end the list mark.
 * Run it in the transaction that locks the profile, so the check and the write are one step.
 */
export async function addReaction(db: Db, profileId: string, { filmId, ...body }: ReactionBody): Promise<TapWork> {
  if (body.kind === 'watched' && (await titleStates(db, profileId, [filmId])).get(filmId)!.seen) return { filmId, added: null, removed: [] };
  const [row] = await db
    .insert(reaction)
    .values({ profileId, filmId, kind: storedKind(body), rating: body.rating ?? null, requestId: body.requestId ?? null })
    .returning({ id: reaction.id });
  await rebuildTaste(db, profileId);
  return { filmId, added: row!.id, removed: [] };
}

/** Takes a film off one list and rebuilds the taste vector. */
export async function removeFromList(db: Db, profileId: string, { filmId, list }: z.infer<typeof listRemoval>): Promise<TapWork> {
  const removed = await db
    .delete(reaction)
    .where(and(eq(reaction.profileId, profileId), eq(reaction.filmId, filmId), inArray(reaction.kind, [...LIST_KINDS[list]])))
    .returning({ id: reaction.id, kind: reaction.kind, rating: reaction.rating, requestId: reaction.requestId, at: sql<string>`${reaction.createdAt}::text` });
  await rebuildTaste(db, profileId);
  return { filmId, added: null, removed };
}

/** Takes back what one tap did: its row goes, or the rows it deleted return with their ids and times. A second run changes nothing. */
export async function undoTap(db: Db, profileId: string, { filmId, added, removed }: TapWork): Promise<void> {
  if (added != null) await db.delete(reaction).where(and(eq(reaction.profileId, profileId), eq(reaction.id, added)));
  if (removed.length)
    await db
      .insert(reaction)
      .values(removed.map(({ at, ...row }) => ({ ...row, profileId, filmId, createdAt: sql`${at}::timestamptz` })))
      .onConflictDoNothing();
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

type MarkRow = { film_id: string; kind: ReactionKind; rating: number | null; at: string; request_id: string | null };

/** The marks of a profile that count now (of `filmIds` when given), the newest first: a film that is rated and on the list has two. */
export async function profileMarks(db: Db, profileId: string, filmIds?: readonly string[]): Promise<MarkRow[]> {
  const only = filmIds ? sql`and film_id = any(${textArray(filmIds)})` : sql``;
  const res = await db.execute<MarkRow>(sql`
    select film_id, kind, rating, created_at as at, request_id from ${filmMarkRows(sql`profile_id = ${profileId} ${only}`)} marks
    order by created_at desc, id desc`);
  return res.rows;
}

export interface TitleState {
  seen: boolean;
  /** The rating of a seen film, or null. */
  rating: number | null;
  /** The kind that marks it seen, so an undo can put a love or a dislike back as it was. */
  seenKind: SeenKind | null;
  onList: boolean;
}

/** Seen, rating and watchlist state of each film in `filmIds`. */
export async function titleStates(db: Db, profileId: string, filmIds: readonly string[]): Promise<Map<string, TitleState>> {
  const rows = filmIds.length ? await profileMarks(db, profileId, filmIds) : [];
  const listed = new Set(rows.filter((r) => r.kind === 'watchlist').map((r) => r.film_id));
  const rated = new Map(rows.filter((r) => LIST_KINDS.history.includes(r.kind)).map((r) => [r.film_id, r]));
  return new Map(
    filmIds.map((id) => {
      const r = rated.get(id);
      return [id, { seen: r != null, rating: r?.rating ?? null, seenKind: (r?.kind as SeenKind | undefined) ?? null, onList: listed.has(id) }];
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
 * The profile's lists from the marks of its films, the newest first. A film that is rated and saved
 * stands in both. A saved film carries the line of the card it was saved from. `only`: the films the age rule
 * admits, when one applies. A line that names a film is then left out: a line saved before a year of birth can name a film
 * the rule refuses now.
 */
export async function profileLists(db: Db, profileId: string, only?: ReadonlySet<string>): Promise<Lists> {
  const rows = await profileMarks(db, profileId);
  const views = new Map(watchOnlyOf(await filmViews(db, rows.map((r) => r.film_id)), only).map((v) => [v.id, v]));
  const lines = await loggedLines(db, profileId, [...new Set(rows.flatMap((r) => (r.kind === 'watchlist' && r.request_id ? [r.request_id] : [])))]);
  const lists: Lists = { watchlist: [], history: [], hidden: [], not_this: [] };
  for (const r of rows) {
    const film = views.get(r.film_id);
    const list = LISTS.find((l) => LIST_KINDS[l].includes(r.kind));
    if (!film || !list) continue;
    const line = r.request_id ? lines.get(r.request_id)?.[film.id] : undefined;
    const saved = list === 'watchlist' && r.request_id ? { requestId: r.request_id, ...((!only || !line?.whyTitle) && line) } : {};
    lists[list].push({ film, kind: r.kind, rating: r.rating, at: new Date(r.at).toISOString(), ...saved });
  }
  return lists;
}
