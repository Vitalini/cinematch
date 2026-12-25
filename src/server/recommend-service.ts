import { z } from 'zod';
import { recommendationLog } from '../db/schema.ts';
import { activeNeverGenres, ceilingOf, implicitRequest, requestCompany } from '../engine/about.ts';
import { minorRule } from '../engine/age.ts';
import { SHORTER_BY_MIN } from '../engine/filters.ts';
import { MOOD_IDS } from '../engine/moods.ts';
import { DEFAULT_K, recommend } from '../engine/recommend.ts';
import { DEFAULT_WEIGHTS, ENGINE_VERSION } from '../engine/weights.ts';
import type { Axes, Ceiling, Company, MoodId, RecommendRequest, RecommendResult, SeedModifier } from '../engine/types.ts';
import { genreLabel } from '../i18n/index.ts';
import { leadAt, llmExplain, type PickFacts } from '../llm/explain.ts';
import { llmParseText } from '../llm/parse-query.ts';
import { filmViews, type FilmView } from './films.ts';
import { countWithout, type BlockingLimit } from './limit-counts.ts';
import { textNames } from './text-names.ts';
import { parseText, unknownTraits, unreadText, withReleaseBound, type AppliedWord, type DroppedPhrase, type ParsedText } from './parse-text.ts';
import { loadAboutYou, statedOf } from './about-store.ts';
import { loadProfile, viewerOf, type EarlierRating } from './profile.ts';
import { RATED_KINDS } from './rating.ts';
import { latestReactions, type LoggedLines } from './reactions.ts';
import { cardLines, KEY_RE, opening, type TitleMark } from './reason-line.ts';
import { askedLevels, renderReasons } from './reason-templates.ts';
import { requestDay } from './request-day.ts';
import { limitsOf, MODIFIERS, readingWithout, REQUEST_PARTS, takenBack } from './request-parts.ts';
import type { Runtime } from './runtime.ts';

/** A Wikidata QID; the length cap keeps a long digit string out of the regex and the query. */
const qid = z.string().max(16).regex(/^Q\d+$/, 'expected a Wikidata QID');
export const COMPANIES = ['solo', 'couple', 'kids'] as const satisfies readonly Company[];

/** The most film ids one request may exclude: twenty pages of five. */
export const MAX_EXCLUDE = 100;

/**
 * The body of `POST /api/v1/recommend`. Free text is parsed on the server; its limits win over the
 * form's. Without a company (in the body or the text) the "About you" answers preset it. `exclude`
 * lists the films the client has shown in this chain of pages ("Five more"); the server keeps no
 * chain, so the next page is the same request with every shown film excluded. `drop` lists the
 * parts of the request the person took back: the text is read as before, then those parts are left
 * out; a length or a company the form names stays. `taken` names the cards that stay on the page,
 * and those an Undo can bring back, by the keys of their lines, so a new card says something else.
 * It never reaches the engine or the log.
 */
export const recommendBody = z
  .object({
    moodId: z.enum(MOOD_IDS).optional(),
    text: z.string().trim().min(1).max(300).optional(),
    maxRuntimeMin: z.number().int().min(30).max(400).optional(),
    company: z.enum(COMPANIES).optional(),
    seed: z.object({ filmId: qid, modifiers: z.array(z.enum(MODIFIERS)).max(4).default([]) }).strict().optional(),
    k: z.number().int().min(1).max(10).default(DEFAULT_K),
    exclude: z.array(qid).max(MAX_EXCLUDE).optional(),
    drop: z.array(z.enum(REQUEST_PARTS)).max(REQUEST_PARTS.length).optional(),
    taken: z.array(z.object({ filmId: qid, key: z.string().max(64).regex(KEY_RE, 'expected the key of a reason line') }).strict()).max(10).optional(),
  })
  .strict();
export type RecommendBody = z.infer<typeof recommendBody>;

/**
 * The body of `POST /api/v1/recommend/changed`: an answered request, and the rating each film had
 * before a visit to Taste changed it (a null kind: none).
 */
export const changedBody = z
  .object({
    requestId: z.uuid(),
    ratingsBefore: z
      .array(z.object({ filmId: qid, kind: z.enum(RATED_KINDS).nullable(), rating: z.number().int().min(1).max(10).nullable() }).strict())
      .min(1)
      .max(100),
  })
  .strict();

/** What the server took from the request, so the UI can show it back. */
export interface Understood {
  /** The company the picks are for: the one the request names, else the one the "About you" answers preset. */
  company: Company;
  moodId?: MoodId;
  maxRuntimeMin?: number;
  genres?: string[];
  seed?: { filmId: string; title: string; year: number | null; modifiers: SeedModifier[] };
  /** What "newer" and "shorter" come to for this seed: the first release year and the longest runtime. */
  seedLimits?: { fromYear?: number; maxRuntimeMin?: number };
  /** The person the text names: the picks are their films (as director, else as actor). */
  person?: { id: string; name: string; role: 'director' | 'actor' };
  /** The text asks for films like a series: the picks are empty. */
  series?: { id: string; title: string };
  /** The text asks for films like a title the catalog does not have, spelled close to this film: the picks are empty. */
  didYouMean?: { phrase: string; filmId: string; title: string; year: number | null };
  axes?: Partial<Axes>;
  /** The decade or the year the text names: every pick is from it. */
  era?: { from: number; to: number };
  /** The text asks for new films: every pick is released on or after this day (`YYYY-MM-DD`). */
  releasedSince?: string;
  /** The rule words the text applies: "slow", "fast" (a pace bound), "not_dark" (a tone bound), "not_scary" (no horror). */
  applied?: AppliedWord[];
  /** The text has words no rule reads: the picks also rank by their meaning. */
  semantic?: true;
  /** The phrases the text has that were understood but set nothing, with the reason. */
  dropped?: DroppedPhrase[];
  /** Words that ask for something the catalogue does not know ("silent"), as typed. */
  unknown?: string[];
  includeDocumentaries?: boolean;
  lesserKnown?: boolean;
  /** The text named nothing the app knows and found no clear match: the picks are empty. */
  unclear?: true;
  /** The viewer's age rule filters the picks: the child rule under 13, the teen rule from 13 to 17. */
  suitability?: 'family' | 'child' | 'teen';
  /** Under a kids rule fewer than five films fit the mood: how many picks fit it, then picks that fit these close moods. */
  kidsFill?: { fit: number; moods: MoodId[] };
  /** Genre buckets no pick has: the viewer's never genres this request does not lift, then those its text rules out ("not a western"). */
  without?: string[];
  /** The genres of `without` that only the text rules out, so the person can take them back. */
  leftOut?: string[];
  /** The viewer's intensity ceiling, on a request that names no topic. */
  ceiling?: Ceiling;
  /** No film fits: the limits the person can take away, one at a time, with the films each would free. */
  blocking?: BlockingLimit[];
}

export interface Pick {
  film: FilmView;
  /** The card's reason: one sentence that no other card of the page repeats. */
  why: string;
  /** What `why` leads with, as a short code. The client sends it back in `taken`. */
  whyKey: string;
  /** The place of a film title inside `why`. Absent when it names no film. */
  whyTitle?: TitleMark;
  /** Every reason as a sentence, in the engine's order, for the card's details. */
  reasons: string[];
  score: number;
  /** True when the film is on the profile's watchlist. */
  onList: boolean;
}

export interface RecommendResponse {
  requestId: string;
  items: Pick[];
  understood: Understood;
  engineVersion: string;
  catalogVersion: string;
}

/** What the optional LLM reads to reword a card's line: catalog facts and that line, no TMDB field and no other reason. */
const pickFacts = (p: Pick, lead: readonly string[]): PickFacts => ({
  filmId: p.film.id,
  title: p.film.title,
  year: p.film.year,
  runtimeMin: p.film.runtimeMin,
  genres: p.film.genres.map(genreLabel),
  reasons: [p.why],
  lead,
});

const minDefined = (a?: number, b?: number) => (a == null ? b : b == null ? a : Math.min(a, b));

interface EngineRequest {
  request: RecommendRequest;
  parsed: ParsedText | null;
  reading: ParsedText | null;
  unknown: string[];
  llmUsed: boolean;
}

/**
 * The engine request: the form's fields, then whatever the free text adds. With the optional
 * LLM on, it parses the text first; on any failure the rules parse it. A recency word becomes
 * dates here, counted from the request day. The parts in `drop` leave last, so `parsed` still says
 * all the text holds and `reading` what is left of it.
 */
async function engineRequest(rt: Runtime, body: RecommendBody, today: string): Promise<EngineRequest> {
  const base: RecommendRequest = { company: body.company, moodId: body.moodId, maxRuntimeMin: body.maxRuntimeMin, seed: body.seed, k: body.k, ...(body.exclude?.length && { excludeIds: body.exclude }) };
  const drop = body.drop ?? [];
  if (!body.text) return { request: takenBack(base, base, drop), parsed: null, reading: null, unknown: [], llmUsed: false };
  const names = textNames(await rt.searchIndex());
  const deps = { embedder: await rt.embedder(), names };
  const viaLlm = rt.llm ? await llmParseText(body.text, rt.llm, deps) : null;
  const parsed = withReleaseBound(viaLlm ?? (await parseText(body.text, deps)), today);
  const request = { ...base, ...parsed.request, maxRuntimeMin: minDefined(body.maxRuntimeMin, parsed.request.maxRuntimeMin), k: body.k };
  return {
    request: takenBack(request, base, drop, parsed.applied),
    parsed,
    reading: readingWithout(parsed, drop),
    unknown: unknownTraits(body.text, names),
    llmUsed: viaLlm != null,
  };
}

/** True when free text alone makes the request and the app cannot read it (`unreadText`). */
const unclearText = async (rt: Runtime, body: RecommendBody, parsed: ParsedText | null) =>
  body.text != null && !body.moodId && !body.seed && parsed != null && (await unreadText(rt, body.text, parsed.request));

/** The films that the reasons of `items` name: the loved films and the seed. */
export const reasonFilms = (items: RecommendResult['items']): string[] =>
  items.flatMap((i) => i.reasons.flatMap((f) => (f.kind === 'similar_to_liked' ? f.filmIds : f.kind === 'similar_to_seed' ? [f.filmId] : [])));

/** The profile the engine reads: the reactions (with `earlier` ratings put back), the viewer and the "About you" answers. */
export async function engineProfile(rt: Runtime, profileId: string, earlier?: readonly EarlierRating[]) {
  const [stored, { birthYear, about }] = await Promise.all([loadProfile(rt.db, profileId, earlier), loadAboutYou(rt.db, profileId)]);
  const viewer = viewerOf(birthYear);
  const stated = statedOf(about);
  return { viewer, stated, profile: { ...stored, ...(viewer && { viewer }), ...(stated && { stated }) } };
}

/** How many answered requests the runtime keeps. The second ranking comes right after the first. */
const ANSWERED_KEPT = 20;

/**
 * The shown films of an answered request that the same request does not give with the `earlier`
 * ratings; null when the request is not this profile's or is no longer kept. It only ranks: nothing
 * is rendered, stored or logged, and no language model is called.
 */
export async function changedByRatings(rt: Runtime, profileId: string, requestId: string, earlier: readonly EarlierRating[]): Promise<string[] | null> {
  const answered = rt.answered.get(requestId);
  if (answered?.profileId !== profileId) return null;
  const { profile } = await engineProfile(rt, profileId, earlier);
  const { items } = await recommend({ request: answered.request, profile, catalogVersion: rt.catalogVersion, today: answered.today }, { source: rt.source });
  const without = new Set(items.map((i) => i.filmId));
  return answered.filmIds.filter((id) => !without.has(id));
}

/**
 * Runs the engine for one profile, renders the reasons and logs the call. The year of birth and
 * the "About you" answers are read here for each call and reach only the engine and the
 * response's reason lines and chips: never the log or the LLM.
 */
export async function recommendForProfile(rt: Runtime, profileId: string, body: RecommendBody): Promise<RecommendResponse> {
  const today = requestDay();
  const { request, parsed, reading, unknown, llmUsed: parsedByLlm } = await engineRequest(rt, body, today);
  const { profile, viewer, stated } = await engineProfile(rt, profileId);
  // A series, a "Did you mean" or unread text gets no picks: default picks would look like an answer.
  const named = !body.seed && (parsed?.series != null || parsed?.didYouMean != null);
  const unclear = !named && (await unclearText(rt, body, parsed));
  const result: Omit<RecommendResult, 'inputHash'> =
    named || unclear
      ? { items: [], engineVersion: ENGINE_VERSION, weights: DEFAULT_WEIGHTS, catalogVersion: rt.catalogVersion }
      : await recommend({ request, profile, catalogVersion: rt.catalogVersion, today }, { source: rt.source });

  const seedId = request.seed?.filmId;
  const close = named ? parsed?.didYouMean : undefined;
  const lovedOnPage = (body.taken ?? []).flatMap((l) => (l.key.startsWith('loved:') ? [l.key.slice('loved:'.length)] : []));
  const shown = [...result.items.map((i) => i.filmId), ...reasonFilms(result.items), ...lovedOnPage, ...(seedId ? [seedId] : []), ...(close ? [close.filmId] : [])];
  const views = new Map((await filmViews(rt.db, [...new Set(shown)], today)).map((v) => [v.id, v]));
  const title = (id: string) => views.get(id)?.title ?? id;
  // Films on the watchlist keep that mark on their cards.
  const latest = result.items.length ? await latestReactions(rt.db, profileId, result.items.map((i) => i.filmId)) : [];
  const listed = new Set(latest.filter((r) => r.kind === 'watchlist').map((r) => r.film_id));
  const modifiers = request.seed?.modifiers ?? [];

  // "As you asked" stands for a mood the person picked, never for one the app took from a typed genre.
  const picked = parsed ? undefined : request.moodId;
  const ctx = { title, modifiers, asked: askedLevels({ ...request, moodId: picked }), seed: seedId ? views.get(seedId) : undefined };
  const page = result.items.flatMap((item) => (views.has(item.filmId) ? [{ item, film: views.get(item.filmId)! }] : []));
  const lines = cardLines(page.map(({ item, film }) => ({ film, facts: item.reasons })), ctx, body.taken);
  const items = page.map(({ item, film }, n): Pick => {
    const { why, key, title: whyTitle } = lines[n]!;
    return { film, why, whyKey: key, ...(whyTitle && { whyTitle }), reasons: renderReasons(item.reasons, ctx, why), score: item.score, onList: listed.has(film.id) };
  });
  // With the optional LLM on, a card line is reworded when the reworded line keeps its lead and
  // passes the fact check. A line that carries the viewer's own answers is never sent.
  const rewordable = items.flatMap((pick, n) => (lines[n]!.lead.length && !lines[n]!.private ? [{ pick, lead: lines[n]!.lead }] : []));
  const reworded = rt.llm ? await llmExplain(rewordable.map((r) => pickFacts(r.pick, r.lead)), rt.llm) : null;
  let anyReworded = false;
  for (const { pick, lead } of rewordable) {
    const why = reworded?.get(pick.film.id);
    if (!why || items.some((other) => other !== pick && opening(other.why) === opening(why))) continue;
    pick.why = why;
    anyReworded = true;
    if (pick.whyTitle) pick.whyTitle = { start: leadAt(why, lead[0]!), length: lead[0]!.length };
  }

  // The log keeps the text, not its 768-d vector, and the line of each card for My list. A line
  // that says one of the viewer's own answers is left out.
  const saved: LoggedLines = Object.fromEntries(items.flatMap(({ film, why, whyTitle }, n) => (lines[n]!.private ? [] : [[film.id, { why, ...(whyTitle && { whyTitle }) }]])));
  const logged = { ...request, queryVector: undefined, text: body.text, lines: saved };
  const [log] = await rt.db
    .insert(recommendationLog)
    .values({
      profileId,
      request: logged,
      engineVersion: result.engineVersion,
      weights: result.weights,
      filmIds: result.items.map((i) => i.filmId),
      llmUsed: parsedByLlm || anyReworded,
    })
    .returning({ id: recommendationLog.id });
  if (result.items.length) {
    rt.answered.set(log!.id, { profileId, request, today, filmIds: result.items.map((i) => i.filmId) });
    if (rt.answered.size > ANSWERED_KEPT) rt.answered.delete(rt.answered.keys().next().value!);
  }

  const understood: Understood = { company: requestCompany(request, stated) };
  if (request.moodId) understood.moodId = request.moodId;
  if (request.maxRuntimeMin != null) understood.maxRuntimeMin = request.maxRuntimeMin;
  if (request.genres?.length) understood.genres = request.genres;
  if (seedId && views.has(seedId)) understood.seed = { filmId: seedId, title: title(seedId), year: views.get(seedId)!.year, modifiers };
  const { year, runtimeMin } = (seedId && views.get(seedId)) || { year: null, runtimeMin: null };
  const seedLimits = {
    ...(modifiers.includes('newer') && year != null && { fromYear: year + 1 }),
    ...(modifiers.includes('shorter') && runtimeMin != null && { maxRuntimeMin: runtimeMin - SHORTER_BY_MIN }),
  };
  if (Object.keys(seedLimits).length) understood.seedLimits = seedLimits;
  if (reading?.person) understood.person = reading.person;
  if (named && parsed?.series) understood.series = parsed.series;
  if (close) understood.didYouMean = { ...close, year: views.get(close.filmId)?.year ?? null };
  if (request.axisTarget && !request.moodId) understood.axes = request.axisTarget;
  if (request.years) understood.era = request.years;
  if (request.released) understood.releasedSince = request.released.from;
  if (reading?.applied) understood.applied = reading.applied;
  // Only ranked picks can be matched by meaning: a series, a "Did you mean" or unread text has none.
  if (parsed?.semantic && !named && !unclear) understood.semantic = true;
  if (parsed?.dropped) understood.dropped = parsed.dropped;
  if (unknown.length) understood.unknown = unknown;
  if (request.includeDocumentaries) understood.includeDocumentaries = true;
  if (request.lesserKnown) understood.lesserKnown = true;
  if (unclear) understood.unclear = true;
  const rule = minorRule(viewer);
  if (rule.childAge != null) understood.suitability = 'child';
  else if (rule.teenAge != null) understood.suitability = 'teen';
  if (result.kidsFill) understood.kidsFill = result.kidsFill;
  // The never genres this request keeps, then the genres its text leaves out ("Not scary" already says horror).
  const never = stated ? activeNeverGenres(stated, request, (seedId && views.get(seedId)?.genres) || []) : [];
  const leftOut = (request.withoutGenres ?? []).filter((g) => !(g === 'horror' && reading?.applied?.includes('not_scary')));
  const without = [...new Set([...never, ...leftOut])];
  if (without.length) understood.without = without;
  const onlyText = leftOut.filter((g) => !never.includes(g));
  if (onlyText.length) understood.leftOut = onlyText;
  if (stated) {
    const ceiling = implicitRequest(request) ? ceilingOf(stated.intensity) : null;
    if (ceiling) understood.ceiling = ceiling;
  }
  // A card that asks for a replacement (`taken`) has no room for the rows, so nothing is counted.
  if (!result.items.length && !named && !unclear && !body.taken) {
    const limits = limitsOf(request, { kids: understood.company === 'kids', applied: reading?.applied, leftOut: onlyText });
    if (limits.length) understood.blocking = await countWithout(rt.source, { request, profile, catalogVersion: rt.catalogVersion, today }, limits, reading?.applied);
  }

  return {
    requestId: log!.id,
    items,
    understood,
    engineVersion: result.engineVersion,
    catalogVersion: result.catalogVersion,
  };
}
