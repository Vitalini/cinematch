import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { film, profile, reaction, recommendationLog } from '../db/schema.ts';
import { filmViews, onboardingFilms, type FilmView } from './films.ts';
import { loadProfile } from './profile.ts';
import { addReaction, profileLists, reactionBody, rebuildTaste, removeBody, removeFromList, titleStates, type TitleState } from './reactions.ts';
import { recommendBody, recommendForProfile } from './recommend-service.ts';
import { getRuntime, type Runtime } from './runtime.ts';
import { MAX_QUERY, queryIndex, type Hit } from './search.ts';
import { loadStats } from './stats.ts';
import { clearCookieHeader, COOKIE_NAME, readCookie, resolveSession, verifyProfileId, type Session } from './session.ts';

/** Marks the onboarding screen offers. "seen" marks a film as watched with no effect on the taste. */
export const MARK_KINDS = ['love', 'dislike', 'not_seen', 'seen'] as const;
export type MarkKind = (typeof MARK_KINDS)[number];
/** Marks a profile needs before onboarding counts as done. */
export const ONBOARDING_MIN_MARKS = 10;

export type ErrorCode = 'invalid_json' | 'invalid_request' | 'unknown_film' | 'model_unavailable' | 'server_error';

function json(body: unknown, status = 200, session?: Pick<Session, 'setCookie'>): Response {
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' });
  if (session?.setCookie) headers.set('set-cookie', session.setCookie);
  return new Response(JSON.stringify(body), { status, headers });
}

const fail = (status: number, code: ErrorCode, message: string, session?: Session, issues?: unknown) => json({ error: { code, message, ...(issues ? { issues } : {}) } }, status, session);

async function readBody<T>(req: Request, schema: z.ZodType<T>): Promise<{ ok: true; value: T } | { ok: false; res: Response }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, res: fail(400, 'invalid_json', 'The body is not valid JSON.') };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, res: fail(400, 'invalid_request', 'The body does not match the schema.', undefined, parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))) };
  return { ok: true, value: parsed.data };
}

/** The latest onboarding mark per film of a profile. A loved film with a rating came from a card, not from onboarding. */
async function marksOf(rt: Runtime, profileId: string): Promise<Array<{ filmId: string; kind: MarkKind }>> {
  const res = await rt.db.execute<{ film_id: string; kind: string; rating: number | null }>(sql`
    select distinct on (film_id) film_id, kind, rating from reaction
    where profile_id = ${profileId}
    order by film_id, created_at desc, id desc`);
  return res.rows.flatMap((r) => ((MARK_KINDS as readonly string[]).includes(r.kind) && r.rating == null ? [{ filmId: r.film_id, kind: r.kind as MarkKind }] : []));
}

async function profileSummary(rt: Runtime, profileId: string) {
  const [marks, profile] = await Promise.all([marksOf(rt, profileId), loadProfile(rt.db, profileId)]);
  // `tasteFilms` counts every film that shapes the taste vector: onboarding marks and card reactions.
  return { marked: marks.length, tasteFilms: profile.ratedCount, liked: profile.likedIds.size, minMarks: ONBOARDING_MIN_MARKS };
}

/** `GET /api/v1/health`: catalog size and model state. Starts loading the model when it is idle. */
export async function handleHealth(rt: Runtime): Promise<Response> {
  if (rt.modelState() === 'idle') rt.embedder().catch(() => {});
  const res = await rt.db.execute<{ n: number }>(sql`select count(*)::int as n from film`);
  return json({ ok: true, films: res.rows[0]?.n ?? 0, catalogVersion: rt.catalogVersion, model: rt.modelState() });
}

/** `POST /api/v1/recommend`: five picks with reasons for the device profile. */
export async function handleRecommend(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, recommendBody);
  if (!body.ok) return body.res;
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  if (body.value.text) {
    try {
      await rt.embedder();
    } catch (err) {
      return fail(503, 'model_unavailable', err instanceof Error ? err.message : 'The language model is not available.', session);
    }
  }
  return json(await recommendForProfile(rt, session.profileId, body.value), 200, session);
}

/** The search text of a request, trimmed and cut to the longest query the index reads. */
export const cleanQuery = (q: string | null | undefined) => (q ?? '').trim().slice(0, MAX_QUERY);
const queryOf = (url: URL) => cleanQuery(url.searchParams.get('q'));

/** `GET /api/v1/films/search?q=`: up to eight films with an embedding by title, for the onboarding and seed pickers. */
export async function handleSearch(rt: Runtime, req: Request): Promise<Response> {
  const hits = queryIndex(await rt.searchIndex(), queryOf(new URL(req.url)), { limit: 8, embeddedOnly: true });
  return json({ films: await filmViews(rt.db, hits.map((h) => h.id)) });
}

export type SearchHit = { kind: 'film'; film: FilmView; state: TitleState } & Omit<Hit, 'id'>;
export const SEARCH_LIMIT = 20;

/** Titles and the films of matching people, with the state of each for the profile (none without one). */
export async function searchTitles(rt: Runtime, profileId: string | null, query: string, limit = SEARCH_LIMIT): Promise<SearchHit[]> {
  const hits = queryIndex(await rt.searchIndex(), query, { limit, people: true });
  const ids = hits.map((h) => h.id);
  const [views, states] = await Promise.all([filmViews(rt.db, ids), profileId ? titleStates(rt.db, profileId, ids) : new Map<string, TitleState>()]);
  const byId = new Map(views.map((v) => [v.id, v]));
  return hits.flatMap(({ id, ...hit }) => {
    const film = byId.get(id);
    return film ? [{ kind: 'film' as const, film, ...hit, state: states.get(id) ?? { seen: false, rating: null, onList: false } }] : [];
  });
}

const searchLimit = z.coerce.number().int().min(1).max(30).default(SEARCH_LIMIT);

/** `GET /api/v1/search?q=&limit=`: titles and the films of matching people, with the profile's state of each. */
export async function handleTitleSearch(rt: Runtime, req: Request): Promise<Response> {
  const url = new URL(req.url);
  const limit = searchLimit.safeParse(url.searchParams.get('limit') ?? undefined);
  if (!limit.success) return fail(400, 'invalid_request', 'limit must be an integer from 1 to 30.');
  const query = queryOf(url);
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  return json({ query, results: await searchTitles(rt, session.profileId, query, limit.data) }, 200, session);
}

/** `GET /api/v1/onboarding`: films to mark, with the profile's marks so far. */
export async function handleOnboardingGet(rt: Runtime, req: Request): Promise<Response> {
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  const [films, marks] = await Promise.all([onboardingFilms(rt.db), marksOf(rt, session.profileId)]);
  const shown = new Set(films.map((f) => f.id));
  const extra = await filmViews(rt.db, marks.map((m) => m.filmId).filter((id) => !shown.has(id)));
  return json({ films: [...films, ...extra], marks, minMarks: ONBOARDING_MIN_MARKS }, 200, session);
}

const onboardingBody = z
  .object({
    marks: z.array(z.object({ filmId: z.string().regex(/^Q\d+$/), kind: z.enum(MARK_KINDS) }).strict()).max(100),
    /** Films the user un-marked: their onboarding marks are deleted. An un-mark is sent alone, at once. */
    cleared: z.array(z.string().regex(/^Q\d+$/)).max(100).default([]),
  })
  .strict()
  .refine((b) => b.marks.length + b.cleared.length > 0, { message: 'expected a mark or a cleared film' });

/** `POST /api/v1/onboarding`: stores marks and clears un-marked films; the latest mark per film wins. */
export async function handleOnboardingPost(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, onboardingBody);
  if (!body.ok) return body.res;
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  const ids = [...new Set(body.value.marks.map((m) => m.filmId))];
  const known = await rt.db.select({ id: film.id }).from(film).where(inArray(film.id, ids));
  const missing = ids.filter((id) => !known.some((k) => k.id === id));
  if (missing.length) return fail(400, 'unknown_film', `Unknown film: ${missing.join(', ')}`, session);
  const marked = new Set(ids);
  const cleared = body.value.cleared.filter((id) => !marked.has(id));
  if (cleared.length) {
    await rt.db.delete(reaction).where(and(eq(reaction.profileId, session.profileId), inArray(reaction.filmId, cleared), inArray(reaction.kind, [...MARK_KINDS])));
  }
  if (body.value.marks.length) await rt.db.insert(reaction).values(body.value.marks.map((m) => ({ profileId: session.profileId, filmId: m.filmId, kind: m.kind })));
  await rebuildTaste(rt.db, session.profileId);
  return json(await profileSummary(rt, session.profileId), 200, session);
}

async function knownFilm(rt: Runtime, filmId: string): Promise<boolean> {
  return (await rt.db.select({ id: film.id }).from(film).where(eq(film.id, filmId))).length > 0;
}

/** `POST /api/v1/reactions`: one reaction to a film; the latest reaction per film wins. */
export async function handleReactionPost(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, reactionBody);
  if (!body.ok) return body.res;
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  if (!(await knownFilm(rt, body.value.filmId))) return fail(400, 'unknown_film', `Unknown film: ${body.value.filmId}`, session);
  await addReaction(rt.db, session.profileId, body.value);
  return json(await profileSummary(rt, session.profileId), 200, session);
}

/** `DELETE /api/v1/reactions`: takes a film off one list (watchlist, history, hidden, not this). */
export async function handleReactionDelete(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, removeBody);
  if (!body.ok) return body.res;
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  await removeFromList(rt.db, session.profileId, body.value);
  return json(await profileSummary(rt, session.profileId), 200, session);
}

/** `GET /api/v1/profile/lists`: watchlist, history, hidden and "not this" films, the newest first. */
export async function handleLists(rt: Runtime, req: Request): Promise<Response> {
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  return json(await profileLists(rt.db, session.profileId), 200, session);
}

/** `GET /api/v1/stats`: what the device profile has seen, computed from its own reactions. */
export async function handleStats(rt: Runtime, req: Request): Promise<Response> {
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  return json(await loadStats(rt.db, session.profileId), 200, session);
}

/**
 * `DELETE /api/v1/profile`: deletes the device profile with its reactions, taste and request log, and clears
 * the cookie. The next request starts a new, empty profile.
 */
export async function handleProfileDelete(rt: Runtime, req: Request): Promise<Response> {
  const id = verifyProfileId(readCookie(req.headers.get('cookie'), COOKIE_NAME), rt.cookieSecret);
  // The request log keeps the typed text; it goes with the profile rather than being orphaned.
  if (id) await rt.db.delete(recommendationLog).where(eq(recommendationLog.profileId, id));
  const deleted = id ? await rt.db.delete(profile).where(eq(profile.id, id)).returning({ id: profile.id }) : [];
  return json({ reset: deleted.length > 0 }, 200, { setCookie: clearCookieHeader() });
}

/** `GET /api/v1/profile`: how many films the device profile has marked. */
export async function handleProfile(rt: Runtime, req: Request): Promise<Response> {
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  return json(await profileSummary(rt, session.profileId), 200, session);
}

/** Wraps a handler for a Next.js route: the process runtime, and a JSON 500 on any failure. */
export function route(handler: (rt: Runtime, req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return async (req) => {
    try {
      return await handler(await getRuntime(), req);
    } catch (err) {
      console.error('[cinematch]', err);
      return fail(500, 'server_error', 'The server could not answer this request.');
    }
  };
}

