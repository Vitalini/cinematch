import { createHash } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { film, profile, reaction, recommendationLog, tvSeries } from '../db/schema.ts';
import { filmViews, lovedAverage, onboardingFilms, type FilmView } from './films.ts';
import { minorRule, NO_RULE, TEEN_AGE, type Suitability } from '../engine/age.ts';
import { aboutSchema, loadAboutYou, normaliseAbout } from './about-store.ts';
import { loadProfile, viewerOf } from './profile.ts';
import { RATED_KINDS, ratingLevel, type RatedKind, type RatingLevel } from './rating.ts';
import { addReaction, latestReactions, profileLists, reactionBody, rebuildTaste, removeBody, removeFromList, titleStates, type TitleState } from './reactions.ts';
import { profileReleaseList, RELEASE_COMPANIES, RELEASE_ORDERS, RELEASE_WINDOWS, releaseList } from './releases.ts';
import { requestDay } from './request-day.ts';
import { changedBody, changedByRatings, recommendBody, recommendForProfile } from './recommend-service.ts';
import { gated } from './gate.ts';
import { forgetAnswers, getRuntime, type Runtime } from './runtime.ts';
import { MAX_QUERY, onlyClosest, personFilms, queryIndex, queryPeople, type Hit, type PersonHit } from './search.ts';
import { removeWatch, seriesStates, seriesViews, setWatch, UNSEEN_SERIES, unwatchBody, watchBody, watchedSeries, type SeriesState, type SeriesView } from './series.ts';
import { loadStats } from './stats.ts';
import { badgeProgress, isThemeId, orderThemes, themeOffers, themePack, visibleThemes } from './themes.ts';
import { clearCookieHeader, COOKIE_NAME, readCookie, resolveSession, verifyProfileId, type Session } from './session.ts';

/** Rated films a profile needs before onboarding counts as done. */
export const ONBOARDING_MIN_MARKS = 10;

export type ErrorCode = 'invalid_json' | 'invalid_request' | 'unknown_film' | 'unknown_series' | 'unknown_theme' | 'unknown_request' | 'no_pack' | 'model_unavailable' | 'maintenance' | 'server_error';

function json(body: unknown, status = 200, session?: Pick<Session, 'setCookie'>): Response {
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' });
  if (session?.setCookie) headers.set('set-cookie', session.setCookie);
  return new Response(JSON.stringify(body), { status, headers });
}

const fail = (status: number, code: ErrorCode, message: string, session?: Session, issues?: unknown) => json({ error: { code, message, ...(issues ? { issues } : {}) } }, status, session);

const issuesOf = (error: z.ZodError) => error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));

async function readBody<T>(req: Request, schema: z.ZodType<T>): Promise<{ ok: true; value: T } | { ok: false; res: Response }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, res: fail(400, 'invalid_json', 'The body is not valid JSON.') };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, res: fail(400, 'invalid_request', 'The body does not match the schema.', undefined, issuesOf(parsed.error)) };
  return { ok: true, value: parsed.data };
}

/** The level a rating shows, and what its row stores: old rows hold a 1-10 rating. */
export type FilmRating = { filmId: string; level: RatingLevel; kind: RatedKind; rating: number | null };

/** The rating of every film a profile has rated, on any screen, from the latest reaction per film. */
async function ratingsOf(rt: Runtime, profileId: string): Promise<FilmRating[]> {
  return (await latestReactions(rt.db, profileId)).flatMap((r) => {
    const level = ratingLevel(r.kind, r.rating);
    return level ? [{ filmId: r.film_id, level, kind: r.kind as RatedKind, rating: r.rating }] : [];
  });
}

async function profileSummary(rt: Runtime, profileId: string) {
  const [ratings, profile] = await Promise.all([ratingsOf(rt, profileId), loadProfile(rt.db, profileId)]);
  const lovedAxes = await lovedAverage(rt.db, [...profile.likedIds]);
  return { marked: ratings.length, tasteFilms: profile.ratedCount, liked: profile.likedIds.size, minMarks: ONBOARDING_MIN_MARKS, ...(lovedAxes && { lovedAxes }) };
}

/** `GET /api/v1/health`: catalog size and model state. Starts loading the model when it is idle. */
export async function handleHealth(rt: Runtime): Promise<Response> {
  if (rt.modelState() === 'idle') rt.embedder().catch(() => {});
  const res = await rt.db.execute<{ films: number; series: number }>(sql`select (select count(*)::int from film) as films, (select count(*)::int from ${tvSeries}) as series`);
  const counts = res.rows[0];
  return json({ ok: true, films: counts?.films ?? 0, series: counts?.series ?? 0, catalogVersion: rt.catalogVersion, model: rt.modelState() });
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

/** `POST /api/v1/recommend/changed`: the shown films of an answered request that the earlier ratings would not give. */
export async function handleChanged(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, changedBody);
  if (!body.ok) return body.res;
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  const changed = await changedByRatings(rt, session.profileId, body.value.requestId, body.value.ratingsBefore);
  return changed ? json({ changedByRatings: changed }, 200, session) : fail(404, 'unknown_request', 'This request is not known.', session);
}

/** The search text of a request, trimmed and cut to the longest query the index reads. */
export const cleanQuery = (q: string | null | undefined) => (q ?? '').trim().slice(0, MAX_QUERY);
const queryOf = (url: URL) => cleanQuery(url.searchParams.get('q'));

/**
 * `GET /api/v1/films/search?q=`: up to eight films with an embedding by title, for the onboarding and
 * seed pickers; `closest` is true when no film is the query or starts with it (`onlyClosest`).
 */
export async function handleSearch(rt: Runtime, req: Request): Promise<Response> {
  const hits = queryIndex(await rt.searchIndex(), queryOf(new URL(req.url)), { limit: 8, embeddedOnly: true });
  return json({ films: await filmViews(rt.db, hits.map((h) => h.id)), closest: onlyClosest(hits) });
}

type HitFields = Omit<Hit, 'id' | 'kind'>;
export type SearchHit = ({ kind: 'film'; film: FilmView; state: TitleState } | { kind: 'series'; series: SeriesView; state: SeriesState }) & HitFields;
export const SEARCH_LIMIT = 20;

/** What Search shows for typed words. */
export interface SearchAnswer {
  query: string;
  results: SearchHit[];
  /** The people whose name matches. */
  people: PersonHit[];
  /** No title is the query or starts with it (`onlyClosest`). */
  closest: boolean;
}

/** Films, series, the titles of matching people and these people, with the state of each title for the profile. */
export async function searchTitles(rt: Runtime, profileId: string | null, query: string, limit = SEARCH_LIMIT): Promise<SearchAnswer> {
  const index = await rt.searchIndex();
  const results = await withStates(rt, profileId, queryIndex(index, query, { limit, people: true }));
  return { query, results, people: queryPeople(index, query), closest: onlyClosest(results) };
}

/** One person's films with the profile's state of each, or null for an unknown id. */
export async function searchPerson(rt: Runtime, profileId: string | null, personId: string): Promise<{ person: PersonHit; results: SearchHit[] } | null> {
  const found = personFilms(await rt.searchIndex(), personId);
  return found && { person: found.person, results: await withStates(rt, profileId, found.hits) };
}

/** A film the engine can compare others with: known, not hidden and with an embedding; else null. */
export async function seedFilm(rt: Runtime, id: string): Promise<SeedFilm | null> {
  const known = (await rt.searchIndex()).titles.some((e) => e.id === id && e.kind === 'film' && e.embedded && !e.hidden);
  const film = known ? (await filmViews(rt.db, [id]))[0] : undefined;
  return film ? { id, title: film.title, year: film.year } : null;
}
export type SeedFilm = Pick<FilmView, 'id' | 'title' | 'year'>;

/** The `n` films loved last that can start a "Films like this" request. */
export async function lovedSeeds(rt: Runtime, profileId: string | null, n = 3): Promise<SeedFilm[]> {
  if (!profileId) return [];
  const { titles } = await rt.searchIndex();
  const usable = new Set(titles.filter((e) => e.embedded && !e.hidden).map((e) => e.id));
  const loved = (await latestReactions(rt.db, profileId)).filter((r) => usable.has(r.film_id) && ratingLevel(r.kind, r.rating) === 'loved');
  return (await filmViews(rt.db, loved.slice(0, n).map((r) => r.film_id))).map(({ id, title, year }) => ({ id, title, year }));
}

/** The view and the state of each hit (none without a profile). */
async function withStates(rt: Runtime, profileId: string | null, hits: readonly Hit[]): Promise<SearchHit[]> {
  const filmIds = hits.filter((h) => h.kind === 'film').map((h) => h.id);
  const seriesIds = hits.filter((h) => h.kind === 'series').map((h) => h.id);
  const [films, series, filmStates, watched] = await Promise.all([
    filmViews(rt.db, filmIds),
    seriesViews(rt.db, seriesIds),
    profileId ? titleStates(rt.db, profileId, filmIds) : new Map<string, TitleState>(),
    profileId ? seriesStates(rt.db, profileId, seriesIds) : new Map<string, SeriesState>(),
  ]);
  const filmById = new Map(films.map((v) => [v.id, v]));
  const seriesById = new Map(series.map((v) => [v.id, v]));
  return hits.flatMap(({ id, kind, ...hit }): SearchHit[] => {
    if (kind === 'series') {
      const s = seriesById.get(id);
      return s ? [{ kind, series: s, ...hit, state: watched.get(id) ?? UNSEEN_SERIES }] : [];
    }
    const f = filmById.get(id);
    return f ? [{ kind, film: f, ...hit, state: filmStates.get(id) ?? { seen: false, rating: null, seenKind: null, onList: false } }] : [];
  });
}

const searchLimit = z.coerce.number().int().min(1).max(30).default(SEARCH_LIMIT);

/**
 * `GET /api/v1/search?q=&limit=`: titles and the films of matching people, with the profile's state of
 * each, and these people.
 */
export async function handleTitleSearch(rt: Runtime, req: Request): Promise<Response> {
  const url = new URL(req.url);
  const limit = searchLimit.safeParse(url.searchParams.get('limit') ?? undefined);
  if (!limit.success) return fail(400, 'invalid_request', 'limit must be an integer from 1 to 30.');
  const query = queryOf(url);
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  return json(await searchTitles(rt, session.profileId, query, limit.data), 200, session);
}

/**
 * `GET /api/v1/onboarding`: films to rate, with the profile's ratings so far from any screen, its year
 * of birth and its "About you" answers. The films, the theme order and the packs follow the answers.
 */
export async function handleOnboardingGet(rt: Runtime, req: Request): Promise<Response> {
  const pack = new URL(req.url).searchParams.get('pack');
  if (pack != null && !isThemeId(pack)) return fail(400, 'unknown_theme', `Unknown theme: ${pack}`);
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  const [ratings, { birthYear, about }] = await Promise.all([ratingsOf(rt, session.profileId), loadAboutYou(rt.db, session.profileId)]);
  const rule = minorRule(viewerOf(birthYear));
  const [catalog, forViewer] = await Promise.all([rt.themeCounts(NO_RULE), rt.themeCounts(rule)]);
  const themes = orderThemes(themeOffers(catalog, forViewer), about);
  if (pack != null) {
    if (!themes.some((th) => th.id === pack && th.pack)) return fail(404, 'no_pack', `The theme ${pack} has no pack for this profile.`, session);
    const ids = await themePack(rt.db, pack, rule, about ?? {});
    const inPack = new Set(ids);
    return json({ films: await filmViews(rt.db, ids), ratings: ratings.filter((r) => inPack.has(r.filmId)) }, 200, session);
  }
  const films = await onboardingFilms(rt.db, rule, about);
  const shown = new Set(films.map((f) => f.id));
  const [extra, { lovedAxes }] = await Promise.all([filmViews(rt.db, ratings.map((m) => m.filmId).filter((id) => !shown.has(id))), profileSummary(rt, session.profileId)]);
  return json({ films: [...films, ...extra], ratings, lovedAxes, minMarks: ONBOARDING_MIN_MARKS, birthYear, about, themes }, 200, session);
}

/** `GET /api/v1/badges`: two badges per visible theme, counted from the profile's ratings. */
export async function handleBadges(rt: Runtime, req: Request): Promise<Response> {
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  const themes = visibleThemes(await rt.themeCounts(NO_RULE));
  return json(await badgeProgress(rt.db, session.profileId, themes), 200, session);
}

const onboardingBody = z
  .object({
    marks: z.array(z.object({ filmId: z.string().regex(/^Q\d+$/), kind: z.enum(RATED_KINDS) }).strict()).max(100),
    /** Films whose rating the user cleared: their love, seen and dislike rows are deleted. */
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
    await rt.db.delete(reaction).where(and(eq(reaction.profileId, session.profileId), inArray(reaction.filmId, cleared), inArray(reaction.kind, [...RATED_KINDS])));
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

/** `GET /api/v1/profile/lists`: watchlist, history, hidden and "not this" films, and the watched series, the newest first. */
export async function handleLists(rt: Runtime, req: Request): Promise<Response> {
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  const [lists, series] = await Promise.all([profileLists(rt.db, session.profileId), watchedSeries(rt.db, session.profileId)]);
  return json({ ...lists, series }, 200, session);
}

/** `PUT /api/v1/series/watch`: marks a series seen in full or by seasons, and rates it. */
export async function handleSeriesWatchPut(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, watchBody);
  if (!body.ok) return body.res;
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  const result = await setWatch(rt.db, session.profileId, body.value);
  if (result.ok) return json(result.state, 200, session);
  return result.error === 'unknown_series'
    ? fail(400, 'unknown_series', `Unknown series: ${body.value.seriesId}`, session)
    : fail(400, 'invalid_request', 'The season count of this series is unknown: only "full" can be set.', session);
}

/** `DELETE /api/v1/series/watch`: un-marks a series. */
export async function handleSeriesWatchDelete(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, unwatchBody);
  if (!body.ok) return body.res;
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  return json({ removed: await removeWatch(rt.db, session.profileId, body.value.seriesId) }, 200, session);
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
  if (id) forgetAnswers(rt, id);
  const deleted = id ? await rt.db.delete(profile).where(eq(profile.id, id)).returning({ id: profile.id }) : [];
  return json({ reset: deleted.length > 0 }, 200, { setCookie: clearCookieHeader() });
}

/** `GET /api/v1/profile`: how many films the device profile has rated, its year of birth and its "About you" answers. */
export async function handleProfile(rt: Runtime, req: Request): Promise<Response> {
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  const [summary, aboutYou] = await Promise.all([profileSummary(rt, session.profileId), loadAboutYou(rt.db, session.profileId)]);
  return json({ ...summary, ...aboutYou }, 200, session);
}

/** A year of birth from 1900 to the current UTC year (never a date), and the "About you" answers; null removes either. */
const profilePatchBody = (thisYear: number) =>
  z
    .object({ birthYear: z.number().int().min(1900).max(thisYear).nullable().optional(), about: aboutSchema.nullable().optional() })
    .strict()
    .refine((b) => b.birthYear !== undefined || b.about !== undefined, { message: 'expected birthYear or about' });

/** `PATCH /api/v1/profile`: sets, changes or removes the year of birth and the answers in one write; answers the summary. */
export async function handleProfilePatch(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, profilePatchBody(new Date().getUTCFullYear()));
  if (!body.ok) return body.res;
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  const { birthYear, about } = body.value;
  const values = { ...(birthYear !== undefined && { birthYear }), ...(about !== undefined && { about: about && normaliseAbout(about) }) };
  // A failed query's error lists its parameters, the year and the answers among them, and route() logs the error.
  await rt.db.update(profile).set(values).where(eq(profile.id, session.profileId)).catch(() => {
    throw new Error('The profile could not be saved.');
  });
  return json(await profileSummary(rt, session.profileId), 200, session);
}

const AUDIENCE_RULES: Readonly<Record<'family' | 'teen', Suitability>> = { family: { ...NO_RULE, kids: true }, teen: { ...NO_RULE, teenAge: TEEN_AGE } };
/** Strict: a misspelled `audience` must not give the list without its age rule. */
const freshQuery = z.object({ window: z.enum(RELEASE_WINDOWS), audience: z.enum(['family', 'teen']).optional() }).strict();
const profileFreshQuery = z
  .object({ window: z.enum(RELEASE_WINDOWS), company: z.enum(RELEASE_COMPANIES).optional(), order: z.enum(RELEASE_ORDERS).default('views') })
  .refine((q) => q.window === 'now' || q.order === 'views', { path: ['order'], message: 'only the window "now" has a taste order' });

function readQuery<T>(req: Request, schema: z.ZodType<T>): { ok: true; value: T } | { ok: false; res: Response } {
  const parsed = schema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, res: fail(400, 'invalid_request', 'The query does not match the schema.', undefined, issuesOf(parsed.error)) };
}

/** True when an `If-None-Match` header holds `etag`. */
const matchesEtag = (header: string | null, etag: string) => (header ?? '').split(',').some((tag) => ['*', etag].includes(tag.trim().replace(/^W\//, '')));

/**
 * `GET /api/v1/fresh?window=now|soon&audience=family|teen`: films released in the last 56 days, or
 * in the next 90. The same answer for everybody, so it can be cached: no cookie is read or set and
 * nothing is stored. `now` does not mean that a cinema shows the film today.
 */
export async function handleFresh(rt: Runtime, req: Request): Promise<Response> {
  const query = readQuery(req, freshQuery);
  if (!query.ok) return query.res;
  const { window, audience } = query.value;
  const body = JSON.stringify(await releaseList(rt.db, { window, today: requestDay(), rule: audience ? AUDIENCE_RULES[audience] : NO_RULE }));
  const etag = `"${createHash('sha256').update(body).digest('base64url')}"`;
  const headers = { 'cache-control': 'public, max-age=300', etag };
  if (matchesEtag(req.headers.get('if-none-match'), etag)) return new Response(null, { status: 304, headers });
  return new Response(body, { headers: { ...headers, 'content-type': 'application/json' } });
}

/**
 * `GET /api/v1/profile/fresh?window=now|soon&company=solo|couple|kids|any&order=views|taste`: the
 * same lists for the device profile, with its age rule, its lists and its never genres.
 */
export async function handleProfileFresh(rt: Runtime, req: Request): Promise<Response> {
  const query = readQuery(req, profileFreshQuery);
  if (!query.ok) return query.res;
  const session = await resolveSession(rt.db, req, rt.cookieSecret);
  return json(await profileReleaseList(rt, session.profileId, query.value), 200, session);
}

/**
 * Wraps a handler for a Next.js route: the process runtime, a JSON 500 on any failure, and the
 * maintenance gate (503 `maintenance` while a restore swaps the database).
 */
export function route(handler: (rt: Runtime, req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return (req) =>
    gated(async () => {
      try {
        return await handler(await getRuntime(), req);
      } catch (err) {
        console.error('[cinematch]', err);
        return fail(500, 'server_error', 'The server could not answer this request.');
      }
    });
}

