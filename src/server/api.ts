import { createHash } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { film, profile, reaction, tvSeries } from '../db/schema.ts';
import { filmViews, lovedAverage, onboardingFilms, type FilmView } from './films.ts';
import { minorRule, NO_RULE, TEEN_AGE, type Suitability } from '../engine/age.ts';
import { aboutSchema, loadAboutYou, normaliseAbout } from './about-store.ts';
import { admittedFor, lookupRule, profileViewer } from './lookup-rule.ts';
import { loadProfile, viewerOf } from './profile.ts';
import { RATED_KINDS, ratingLevel, SEEN_KINDS, type RatedKind, type RatingLevel } from './rating.ts';
import { addReaction, profileLists, profileMarks, reactionBody, rebuildTaste, removeBody, removeFromList, titleStates, undoTap, type TapWork, type TitleState } from './reactions.ts';
import { RELEASE_WINDOWS, releaseList } from './release-list.ts';
import { profileReleaseList, RELEASE_COMPANIES, RELEASE_ORDERS } from './releases.ts';
import { requestDay } from './request-day.ts';
import { changedBody, changedByRatings, recommendBody, recommendForProfile } from './recommend-service.ts';
import { routeWith } from './route.ts';
import { forgetAnswers, getRuntime, tapKey, type Runtime } from './runtime.ts';
import { MAX_QUERY, onlyClosest, personFilms, queryIndex, queryPeople, type Hit, type PersonHit } from './search.ts';
import { removeWatch, seriesStates, seriesViews, setWatch, UNSEEN_SERIES, unwatchBody, watchBody, watchedSeries, watchedView, type SeriesState, type SeriesView } from './series.ts';
import { loadStats } from './stats.ts';
import { badgeProgress, isThemeId, orderThemes, themeOffers, themePack, visibleThemes } from './themes.ts';
import { fromOtherOrigin, NO_PROFILE, readSession, removeProfile, signedProfileId, startSession, writeProfile, type Written } from './session.ts';
import { suitabilityOf, type LookupSuitability } from './suitability.ts';

/** Rated films a profile needs before onboarding counts as done. */
export const ONBOARDING_MIN_MARKS = 10;

export type ErrorCode = 'invalid_json' | 'invalid_request' | 'unknown_film' | 'unknown_series' | 'unknown_theme' | 'unknown_request' | 'unknown_tap' | 'removed_since' | 'no_pack' | 'model_unavailable' | 'no_profile' | 'cross_origin' | 'unsupported_media_type' | 'maintenance' | 'server_error';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

const fail = (status: number, code: ErrorCode, message: string, extra: Record<string, unknown> = {}) => json({ error: { code, message, ...extra } }, status);

/** The answer to a write without a stored profile. Nothing was written, so the client may start a profile and repeat it. */
const noProfile = ({ cookie }: { cookie: boolean }) =>
  fail(409, 'no_profile', 'There is no profile to save this in. Start one with POST /api/v1/session, then send the request again with its cookie.', { cookie });

const issuesOf = (error: z.ZodError) => error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));

async function readBody<T>(req: Request, schema: z.ZodType<T>): Promise<{ ok: true; value: T } | { ok: false; res: Response }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, res: fail(400, 'invalid_json', 'The body is not valid JSON.') };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, res: fail(400, 'invalid_request', 'The body does not match the schema.', { issues: issuesOf(parsed.error) }) };
  return { ok: true, value: parsed.data };
}

/** The level a rating shows, and what its row stores: old rows hold a 1-10 rating. */
export type FilmRating = { filmId: string; level: RatingLevel; kind: RatedKind; rating: number | null };

/** The rating of every film a profile has rated, on any screen, also of a film that is on the list. */
async function ratingsOf(rt: Runtime, profileId: string): Promise<FilmRating[]> {
  return (await profileMarks(rt.db, profileId)).flatMap((r) => {
    const level = ratingLevel(r.kind, r.rating);
    return level ? [{ filmId: r.film_id, level, kind: r.kind as RatedKind, rating: r.rating }] : [];
  });
}

async function profileSummary(rt: Runtime, profileId: string) {
  const [ratings, profile] = await Promise.all([ratingsOf(rt, profileId), loadProfile(rt.db, profileId)]);
  const lovedAxes = await lovedAverage(rt.db, [...profile.likedIds]);
  return { marked: ratings.length, tasteFilms: profile.ratedCount, liked: profile.likedIds.size, minMarks: ONBOARDING_MIN_MARKS, ...(lovedAxes && { lovedAxes }) };
}

/** Answers a write with the summary, or with the 409 when there is no profile. */
const saved = async (rt: Runtime, written: Written<unknown>) => (written.ok ? json(await profileSummary(rt, written.profileId)) : noProfile(written));

/** Runs a removal and gives the id to answer for: without a profile there is nothing to remove. */
async function removeFrom(rt: Runtime, req: Request, run: (tx: Db, profileId: string) => Promise<void>): Promise<string> {
  const written = await writeProfile(rt, req, run);
  return written.ok ? written.profileId : NO_PROFILE;
}

/** `POST /api/v1/session`: keeps the stored profile of the cookie, or starts one. No other request of the app starts a profile. */
export async function handleSession(rt: Runtime, req: Request): Promise<Response> {
  if (fromOtherOrigin(req)) return fail(403, 'cross_origin', 'This request must come from a page of this server.');
  const type = req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') return fail(415, 'unsupported_media_type', 'Send the request as application/json.');
  const setCookie = await startSession(rt, req);
  return json({ started: setCookie !== null }, 200, setCookie ? { 'set-cookie': setCookie } : {});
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
  const profileId = await readSession(rt, req);
  if (body.value.text) {
    try {
      await rt.embedder();
    } catch (err) {
      return fail(503, 'model_unavailable', err instanceof Error ? err.message : 'The language model is not available.');
    }
  }
  return json(await recommendForProfile(rt, profileId, body.value));
}

/** `POST /api/v1/recommend/changed`: the shown films of an answered request that the earlier ratings would not give. */
export async function handleChanged(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, changedBody);
  if (!body.ok) return body.res;
  const profileId = await readSession(rt, req);
  const changed = await changedByRatings(rt, profileId, body.value.requestId, body.value.ratingsBefore);
  return changed ? json({ changedByRatings: changed }) : fail(404, 'unknown_request', 'This request is not known.');
}

/** The search text of a request, trimmed and cut to the longest query the index reads. */
export const cleanQuery = (q: string | null | undefined) => (q ?? '').trim().slice(0, MAX_QUERY);
const queryOf = (url: URL) => cleanQuery(url.searchParams.get('q'));

/**
 * `GET /api/v1/films/search?q=`: up to eight films with an embedding by title, for the onboarding and
 * seed pickers, without the films the age rule of the profile refuses; `closest` is true when no
 * film is the query or starts with it (`onlyClosest`).
 */
export async function handleSearch(rt: Runtime, req: Request): Promise<Response> {
  const rule = await lookupRule(rt, await readSession(rt, req));
  const hits = queryIndex(await rt.searchIndex(), queryOf(new URL(req.url)), { limit: 8, embeddedOnly: true, only: rule?.only });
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
  /** The age rule of the profile that limits the answer, also when it left nothing out. Absent for an adult and with no year of birth. */
  suitability?: LookupSuitability;
}

/**
 * Films, series, the titles of matching people and these people, with the state of each title for
 * the profile. Under 18 only the films the picks admit, and no series.
 */
export async function searchTitles(rt: Runtime, profileId: string | null, query: string, limit = SEARCH_LIMIT): Promise<SearchAnswer> {
  const rule = await lookupRule(rt, profileId);
  const index = await rt.searchIndex();
  const results = await withStates(rt, profileId, queryIndex(index, query, { limit, people: true, only: rule?.only }));
  return { query, results, people: queryPeople(index, query, rule?.only), closest: onlyClosest(results), ...(rule && { suitability: rule.suitability }) };
}

/** One person's films that `searchTitles` could give this profile, with its state of each; null for an unknown id and for a person with no such film. */
export async function searchPerson(rt: Runtime, profileId: string | null, personId: string): Promise<(Pick<SearchAnswer, 'results' | 'suitability'> & { person: PersonHit }) | null> {
  const rule = await lookupRule(rt, profileId);
  const found = personFilms(await rt.searchIndex(), personId, rule?.only);
  return found && { person: found.person, results: await withStates(rt, profileId, found.hits), ...(rule && { suitability: rule.suitability }) };
}

/** A film the engine can compare others with: known, not hidden, with an embedding and admitted by the age rule of the profile; else null. */
export async function seedFilm(rt: Runtime, profileId: string | null, id: string): Promise<SeedFilm | null> {
  const rule = await lookupRule(rt, profileId);
  if (rule && !rule.only.has(id)) return null;
  const known = (await rt.searchIndex()).titles.some((e) => e.id === id && e.kind === 'film' && e.embedded && !e.hidden);
  const film = known ? (await filmViews(rt.db, [id]))[0] : undefined;
  return film ? { id, title: film.title, year: film.year } : null;
}
export type SeedFilm = Pick<FilmView, 'id' | 'title' | 'year'>;

/** The `n` films loved last that can start a "Films like this" request, by the terms of `seedFilm`. */
export async function lovedSeeds(rt: Runtime, profileId: string | null, n = 3): Promise<SeedFilm[]> {
  if (!profileId) return [];
  const rule = await lookupRule(rt, profileId);
  const { titles } = await rt.searchIndex();
  const usable = new Set(titles.filter((e) => e.embedded && !e.hidden && (!rule || rule.only.has(e.id))).map((e) => e.id));
  const loved = (await profileMarks(rt.db, profileId)).filter((r) => usable.has(r.film_id) && ratingLevel(r.kind, r.rating) === 'loved');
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
  const profileId = await readSession(rt, req);
  return json(await searchTitles(rt, profileId, query, limit.data));
}

/**
 * `GET /api/v1/onboarding`: films to rate, with the profile's ratings so far from any screen, its year
 * of birth and its "About you" answers. The films, the theme order and the packs follow the answers.
 * `refused` holds the ids of the films that stand there only for their rating: the age rule refuses them.
 */
export async function handleOnboardingGet(rt: Runtime, req: Request): Promise<Response> {
  const pack = new URL(req.url).searchParams.get('pack');
  if (pack != null && !isThemeId(pack)) return fail(400, 'unknown_theme', `Unknown theme: ${pack}`);
  const profileId = await readSession(rt, req);
  const [ratings, { birthYear, about }] = await Promise.all([ratingsOf(rt, profileId), loadAboutYou(rt.db, profileId)]);
  const viewer = viewerOf(birthYear);
  const rule = minorRule(viewer);
  const [catalog, forViewer] = await Promise.all([rt.themeCounts(NO_RULE), rt.themeCounts(rule)]);
  const themes = orderThemes(themeOffers(catalog, forViewer), about);
  if (pack != null) {
    if (!themes.some((th) => th.id === pack && th.pack)) return fail(404, 'no_pack', `The theme ${pack} has no pack for this profile.`);
    const ids = await themePack(rt.db, pack, rule, about ?? {});
    const inPack = new Set(ids);
    return json({ films: await filmViews(rt.db, ids), ratings: ratings.filter((r) => inPack.has(r.filmId)) });
  }
  const films = await onboardingFilms(rt.db, rule, about);
  const shown = new Set(films.map((f) => f.id));
  const [extra, { lovedAxes }, admitted] = await Promise.all([filmViews(rt.db, ratings.map((m) => m.filmId).filter((id) => !shown.has(id))), profileSummary(rt, profileId), admittedFor(rt, viewer)]);
  const refused = admitted ? extra.flatMap((f) => (admitted.has(f.id) ? [] : f.id)) : [];
  return json({ films: [...films, ...extra], refused, ratings, lovedAxes, minMarks: ONBOARDING_MIN_MARKS, birthYear, about, themes });
}

/** `GET /api/v1/badges`: two badges per visible theme, counted from the profile's ratings. */
export async function handleBadges(rt: Runtime, req: Request): Promise<Response> {
  const profileId = await readSession(rt, req);
  const themes = visibleThemes(await rt.themeCounts(NO_RULE));
  return json(await badgeProgress(rt.db, profileId, themes));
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
  const { marks } = body.value;
  const ids = [...new Set(marks.map((m) => m.filmId))];
  const known = await rt.db.select({ id: film.id }).from(film).where(inArray(film.id, ids));
  const missing = ids.filter((id) => !known.some((k) => k.id === id));
  if (missing.length) return fail(400, 'unknown_film', `Unknown film: ${missing.join(', ')}`);
  const marked = new Set(ids);
  const cleared = body.value.cleared.filter((id) => !marked.has(id));
  const store = async (tx: Db, profileId: string) => {
    if (cleared.length) await tx.delete(reaction).where(and(eq(reaction.profileId, profileId), inArray(reaction.filmId, cleared), inArray(reaction.kind, [...SEEN_KINDS])));
    if (marks.length) await tx.insert(reaction).values(marks.map((m) => ({ profileId, filmId: m.filmId, kind: m.kind })));
    await rebuildTaste(tx, profileId);
  };
  return marks.length ? saved(rt, await writeProfile(rt, req, store)) : json(await profileSummary(rt, await removeFrom(rt, req, store)));
}

async function knownFilm(rt: Runtime, filmId: string): Promise<boolean> {
  return (await rt.db.select({ id: film.id }).from(film).where(eq(film.id, filmId))).length > 0;
}

/** How many taps the runtime keeps. An Undo stands on the screen of its tap, so only the latest ones are asked for. */
const TAPS_KEPT = 2000;
type MarkWrite = { work: TapWork; state: TitleState };
const NO_MARKS: TitleState = { seen: false, rating: null, seenKind: null, onList: false };

/** Every write to the marks of a film answers what the film has now, so a screen never has to guess it. `changed` is false when there was nothing to do. */
const marksAnswer = async (rt: Runtime, profileId: string, { work, state }: MarkWrite | { work: null; state: TitleState }) =>
  json({ ...(await profileSummary(rt, profileId)), state, changed: work != null && (work.added != null || work.removed.length > 0) });

/** Runs one tap on a film. A tap that was done before is not done again. */
async function writeTap(rt: Runtime, req: Request, { filmId, tapId }: { filmId: string; tapId?: string }, run: (tx: Db, profileId: string) => Promise<TapWork>): Promise<Written<MarkWrite>> {
  const written = await writeProfile(rt, req, async (tx, id) => {
    const work = (tapId && rt.taps.get(tapKey(id, tapId))) || (await run(tx, id));
    return { work, state: (await titleStates(tx, id, [filmId])).get(filmId)! };
  });
  if (written.ok && tapId) {
    rt.taps.set(tapKey(written.profileId, tapId), written.value.work);
    if (rt.taps.size > TAPS_KEPT) rt.taps.delete(rt.taps.keys().next().value!);
  }
  return written;
}

/** `POST /api/v1/reactions`: one reaction to a film (`film-marks.ts` tells which ones count). */
export async function handleReactionPost(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, reactionBody);
  if (!body.ok) return body.res;
  if (!(await knownFilm(rt, body.value.filmId))) return fail(400, 'unknown_film', `Unknown film: ${body.value.filmId}`);
  const written = await writeTap(rt, req, body.value, (tx, id) => addReaction(tx, id, body.value));
  return written.ok ? marksAnswer(rt, written.profileId, written.value) : noProfile(written);
}

/** Why an Undo is not done. */
const UNDO_REFUSED = {
  unknown_tap: [404, 'This change is not known any more, so it cannot be taken back.'],
  removed_since: [409, 'A later change removed this mark. Take that change back first.'],
} as const;

/**
 * Takes back what one tap did, once: from then on the tap is known as one that did nothing. While a
 * later removal holds its row the Undo is refused, because that removal would bring the row back.
 */
async function undoOnce(rt: Runtime, req: Request, tapId: string): Promise<Written<MarkWrite | keyof typeof UNDO_REFUSED>> {
  const written = await writeProfile(rt, req, async (tx, id) => {
    const work = rt.taps.get(tapKey(id, tapId));
    if (!work) return 'unknown_tap';
    if (work.added != null && [...rt.taps.values()].some((w) => w.removed.some((r) => r.id === work.added))) return 'removed_since';
    await undoTap(tx, id, work);
    return { work, state: (await titleStates(tx, id, [work.filmId])).get(work.filmId)! };
  });
  if (written.ok && typeof written.value === 'object') rt.taps.set(tapKey(written.profileId, tapId), { filmId: written.value.work.filmId, added: null, removed: [] });
  return written;
}

/** `DELETE /api/v1/reactions`: takes a film off one list (watchlist, history, hidden, not this), or takes back what one tap did. */
export async function handleReactionDelete(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, removeBody);
  if (!body.ok) return body.res;
  const remove = body.value;
  const written = 'undo' in remove ? await undoOnce(rt, req, remove.undo) : await writeTap(rt, req, remove, (tx, id) => removeFromList(tx, id, remove));
  if (!written.ok) return marksAnswer(rt, NO_PROFILE, { work: null, state: NO_MARKS });
  if (typeof written.value === 'object') return marksAnswer(rt, written.profileId, written.value);
  const [status, message] = UNDO_REFUSED[written.value];
  return fail(status, written.value, message);
}

/** `GET /api/v1/profile/lists`: watchlist, history, hidden and "not this" films, and the watched series, the newest first. */
export async function handleLists(rt: Runtime, req: Request): Promise<Response> {
  const profileId = await readSession(rt, req);
  const minor = suitabilityOf(await profileViewer(rt, profileId)) != null;
  const [lists, series] = await Promise.all([profileLists(rt.db, profileId, { titledLines: !minor }), watchedSeries(rt.db, profileId)]);
  return json({ ...lists, series });
}

/** `PUT /api/v1/series/watch`: marks a series seen in full or by seasons, and rates it. */
export async function handleSeriesWatchPut(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, watchBody);
  if (!body.ok) return body.res;
  const view = await watchedView(rt.db, body.value);
  if (view === 'unknown_series') return fail(400, 'unknown_series', `Unknown series: ${body.value.seriesId}`);
  if (view === 'unknown_seasons') return fail(400, 'invalid_request', 'The season count of this series is unknown: only "full" can be set.');
  const written = await writeProfile(rt, req, (tx, profileId) => setWatch(tx, profileId, body.value, view));
  return written.ok ? json(written.value) : noProfile(written);
}

/** `DELETE /api/v1/series/watch`: un-marks a series. */
export async function handleSeriesWatchDelete(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, unwatchBody);
  if (!body.ok) return body.res;
  const written = await writeProfile(rt, req, (tx, profileId) => removeWatch(tx, profileId, body.value.seriesId));
  return json({ removed: written.ok && written.value });
}

/** `GET /api/v1/stats`: what the device profile has seen, computed from its own reactions. */
export async function handleStats(rt: Runtime, req: Request): Promise<Response> {
  const profileId = await readSession(rt, req);
  return json(await loadStats(rt.db, profileId));
}

/**
 * `DELETE /api/v1/profile`: deletes the device profile with its reactions, taste and request log. The
 * cookie stays: a late answer that clears it could take the cookie of a newer profile. Its id opens
 * nothing any more, and the next start replaces it.
 */
export async function handleProfileDelete(rt: Runtime, req: Request): Promise<Response> {
  const id = signedProfileId(rt, req);
  const reset = id !== null && (await removeProfile(rt.db, id));
  if (id) forgetAnswers(rt, id);
  return json({ reset });
}

/** `GET /api/v1/profile`: how many films the device profile has rated, its year of birth and its "About you" answers. */
export async function handleProfile(rt: Runtime, req: Request): Promise<Response> {
  const profileId = await readSession(rt, req);
  const [summary, aboutYou] = await Promise.all([profileSummary(rt, profileId), loadAboutYou(rt.db, profileId)]);
  return json({ ...summary, ...aboutYou });
}

/** A year of birth from 1900 to the current UTC year (never a date), and the "About you" answers; null removes either. */
const profilePatchBody = (thisYear: number) =>
  z
    .object({ birthYear: z.number().int().min(1900).max(thisYear).nullable().optional(), about: aboutSchema.nullable().optional() })
    .strict()
    .refine((b) => b.birthYear !== undefined || b.about !== undefined, { message: 'expected birthYear or about' });

/**
 * `PATCH /api/v1/profile`: sets, changes or removes the year of birth and the answers in one write; answers the
 * summary. A body that only clears is a removal, so a form sent empty needs no profile.
 */
export async function handleProfilePatch(rt: Runtime, req: Request): Promise<Response> {
  const body = await readBody(req, profilePatchBody(new Date().getUTCFullYear()));
  if (!body.ok) return body.res;
  const { birthYear, about } = body.value;
  const values = { ...(birthYear !== undefined && { birthYear }), ...(about !== undefined && { about: about && normaliseAbout(about) }) };
  // A failed query's error lists its parameters, the year and the answers among them, and route() logs the error.
  const written = await writeProfile(rt, req, (tx, profileId) =>
    tx.update(profile).set(values).where(eq(profile.id, profileId)).catch(() => {
      throw new Error('The profile could not be saved.');
    }),
  );
  if (!written.ok && Object.values(values).every((v) => v === null)) return json(await profileSummary(rt, NO_PROFILE));
  return saved(rt, written);
}

const AUDIENCE_RULES: Readonly<Record<'family' | 'teen', Suitability>> = { family: { ...NO_RULE, kids: true }, teen: { ...NO_RULE, teenAge: TEEN_AGE } };
/** Strict: a misspelled `audience` must not give the list without its age rule. */
const freshQuery = z.object({ window: z.enum(RELEASE_WINDOWS), audience: z.enum(['family', 'teen']).optional() }).strict();
const profileFreshQuery = z
  .object({ window: z.enum(RELEASE_WINDOWS), company: z.enum(RELEASE_COMPANIES).optional(), order: z.enum(RELEASE_ORDERS).default('views') })
  .refine((q) => q.window === 'now' || q.order === 'views', { path: ['order'], message: 'only the window "now" has a taste order' });

function readQuery<T>(req: Request, schema: z.ZodType<T>): { ok: true; value: T } | { ok: false; res: Response } {
  const parsed = schema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, res: fail(400, 'invalid_request', 'The query does not match the schema.', { issues: issuesOf(parsed.error) }) };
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
  const profileId = await readSession(rt, req);
  return json(await profileReleaseList(rt, profileId, query.value));
}

/** The wrapper of the app's own routes: the process runtime and the full error in the log. */
export const route = routeWith(
  () => getRuntime(),
  (err) => console.error('[cinematch]', err),
);

