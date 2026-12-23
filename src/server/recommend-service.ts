import { z } from 'zod';
import { loadEnv } from '../config/env.ts';
import { recommendationLog } from '../db/schema.ts';
import { activeNeverGenres, ceilingOf, implicitRequest, requestCompany } from '../engine/about.ts';
import { minorRule } from '../engine/age.ts';
import { MOOD_IDS } from '../engine/moods.ts';
import { DEFAULT_K, recommend } from '../engine/recommend.ts';
import { DEFAULT_WEIGHTS, ENGINE_VERSION } from '../engine/weights.ts';
import type { Axes, Ceiling, Company, MoodId, ReasonFact, RecommendRequest, RecommendResult, SeedModifier } from '../engine/types.ts';
import { genreLabel } from '../i18n/index.ts';
import { llmExplain } from '../llm/explain.ts';
import { llmParseText } from '../llm/parse-query.ts';
import { directorNames, filmViews, type FilmView } from './films.ts';
import { textNames } from './text-names.ts';
import { parseText, unreadText, withReleaseBound, type AppliedWord, type DroppedPhrase, type ParsedText } from './parse-text.ts';
import { loadAboutYou, statedOf } from './about-store.ts';
import { loadProfile, viewerOf } from './profile.ts';
import { latestReactions } from './reactions.ts';
import { cardLines } from './reason-line.ts';
import { PRIVATE_FACTS, renderReasons } from './reason-templates.ts';
import type { Runtime } from './runtime.ts';

/** A Wikidata QID; the length cap keeps a long digit string out of the regex and the query. */
const qid = z.string().max(16).regex(/^Q\d+$/, 'expected a Wikidata QID');
export const MODIFIERS = ['lighter', 'darker', 'shorter', 'faster', 'newer'] as const satisfies readonly SeedModifier[];
export const COMPANIES = ['solo', 'couple', 'kids'] as const satisfies readonly Company[];

/** The most film ids one request may exclude: twenty pages of five. */
export const MAX_EXCLUDE = 100;

/**
 * The body of `POST /api/v1/recommend`. Free text is parsed on the server; its limits win over the
 * form's. Without a company (in the body or the text) the "About you" answers preset it. `exclude`
 * lists the films the client has shown in this chain of pages ("Five more"); the server keeps no
 * chain, so the next page is the same request with every shown film excluded.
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
  })
  .strict();
export type RecommendBody = z.infer<typeof recommendBody>;

/** What the server took from the request, so the UI can show it back. */
export interface Understood {
  /** The company the picks are for: the one the request names, else the one the "About you" answers preset. */
  company: Company;
  moodId?: MoodId;
  maxRuntimeMin?: number;
  genres?: string[];
  seed?: { filmId: string; title: string; year: number | null; modifiers: SeedModifier[] };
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
  /** The viewer's intensity ceiling, on a request that names no topic. */
  ceiling?: Ceiling;
}

export interface Pick {
  film: FilmView;
  /** The card's reason line: a fact about this film first, then why it fits the request. */
  why: string;
  /** English reason lines in the engine's order, for the card's details. */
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

/** The selection facts the optional LLM may reword: catalog facts and template lines, no TMDB field. */
const pickFacts = (p: Pick) => ({
  filmId: p.film.id,
  title: p.film.title,
  year: p.film.year,
  runtimeMin: p.film.runtimeMin,
  genres: p.film.genres.map(genreLabel),
  reasons: p.reasons,
});

const minDefined = (a?: number, b?: number) => (a == null ? b : b == null ? a : Math.min(a, b));

/**
 * The engine request: the form's fields, then whatever the free text adds. With the optional
 * LLM on, it parses the text first; on any failure the rules parse it. A recency word becomes
 * dates here, counted from the request day.
 */
async function engineRequest(rt: Runtime, body: RecommendBody, today: string): Promise<{ request: RecommendRequest; parsed: ParsedText | null; llmUsed: boolean }> {
  const base: RecommendRequest = { company: body.company, moodId: body.moodId, maxRuntimeMin: body.maxRuntimeMin, seed: body.seed, k: body.k, ...(body.exclude?.length && { excludeIds: body.exclude }) };
  if (!body.text) return { request: base, parsed: null, llmUsed: false };
  const deps = { embedder: await rt.embedder(), names: textNames(await rt.searchIndex()) };
  const viaLlm = rt.llm ? await llmParseText(body.text, rt.llm, deps) : null;
  const parsed = withReleaseBound(viaLlm ?? (await parseText(body.text, deps)), today);
  return { request: { ...base, ...parsed.request, maxRuntimeMin: minDefined(body.maxRuntimeMin, parsed.request.maxRuntimeMin), k: body.k }, parsed, llmUsed: viaLlm != null };
}

/** True when free text alone makes the request and the app cannot read it (`unreadText`). */
const unclearText = async (rt: Runtime, body: RecommendBody, parsed: ParsedText | null) =>
  body.text != null && !body.moodId && !body.seed && parsed != null && (await unreadText(rt, body.text, parsed.request));

/** The day of the request in UTC. */
export const requestDay = () => loadEnv().CINEMATCH_TODAY ?? new Date().toISOString().slice(0, 10);

/**
 * Runs the engine for one profile, renders the reasons and logs the call. The year of birth and
 * the "About you" answers are read here for each call and reach only the engine and the
 * response's reason lines and chips: never the log or the LLM.
 */
export async function recommendForProfile(rt: Runtime, profileId: string, body: RecommendBody): Promise<RecommendResponse> {
  const today = requestDay();
  const { request, parsed, llmUsed: parsedByLlm } = await engineRequest(rt, body, today);
  const [stored, { birthYear, about }] = await Promise.all([loadProfile(rt.db, profileId), loadAboutYou(rt.db, profileId)]);
  const viewer = viewerOf(birthYear);
  const stated = statedOf(about);
  const profile = { ...stored, ...(viewer && { viewer }), ...(stated && { stated }) };
  // A series, a "Did you mean" or unread text gets no picks: default picks would look like an answer.
  const named = !body.seed && (parsed?.series != null || parsed?.didYouMean != null);
  const unclear = !named && (await unclearText(rt, body, parsed));
  const result: Omit<RecommendResult, 'inputHash'> =
    named || unclear
      ? { items: [], engineVersion: ENGINE_VERSION, weights: DEFAULT_WEIGHTS, catalogVersion: rt.catalogVersion }
      : await recommend({ request, profile, catalogVersion: rt.catalogVersion, today }, { source: rt.source });

  const referenced = result.items.flatMap((i) => i.reasons.flatMap((f) => (f.kind === 'similar_to_liked' ? f.filmIds : f.kind === 'similar_to_seed' ? [f.filmId] : [])));
  const seedId = request.seed?.filmId;
  const close = named ? parsed?.didYouMean : undefined;
  const shown = [...result.items.map((i) => i.filmId), ...referenced, ...(seedId ? [seedId] : []), ...(close ? [close.filmId] : [])];
  const views = new Map((await filmViews(rt.db, [...new Set(shown)])).map((v) => [v.id, v]));
  const title = (id: string) => views.get(id)?.title ?? id;
  // Films on the watchlist keep that mark on their cards.
  const latest = result.items.length ? await latestReactions(rt.db, profileId, result.items.map((i) => i.filmId)) : [];
  const listed = new Set(latest.filter((r) => r.kind === 'watchlist').map((r) => r.film_id));
  const modifiers = request.seed?.modifiers ?? [];

  const ctx = { title, modifiers };
  const shownItems = result.items.filter((i) => views.has(i.filmId));
  const directors = await directorNames(rt.db, shownItems.map((i) => i.filmId));
  const lines = cardLines(shownItems.map((i) => ({ facts: i.reasons, directors: directors.get(i.filmId) ?? [] })), ctx);
  const rendered = shownItems.map((i, n) => ({
    pick: { film: views.get(i.filmId)!, why: lines[n]!.why, reasons: renderReasons(i.reasons, ctx), score: i.score, onList: listed.has(i.filmId) },
    facts: i.reasons,
    private: lines[n]!.private,
  }));
  const items = rendered.map((r) => r.pick);
  // With the optional LLM on, a card line is reworded when the reworded line passes the fact check.
  // A line that carries the viewer's own answers keeps them: it is not reworded.
  const rewordable = rendered.filter((r) => !r.private);
  const shared = (facts: readonly ReasonFact[]) => renderReasons(facts.filter((f) => !PRIVATE_FACTS.has(f.kind)), ctx);
  const reworded = rt.llm ? await llmExplain(rewordable.map((r) => ({ ...pickFacts(r.pick), reasons: shared(r.facts) })), rt.llm) : null;
  for (const { pick } of rewordable) {
    const why = reworded?.get(pick.film.id);
    if (why) pick.why = why;
  }

  // The log keeps the text, not its 768-d vector.
  const logged = { ...request, queryVector: undefined, text: body.text };
  const [log] = await rt.db
    .insert(recommendationLog)
    .values({
      profileId,
      request: logged,
      engineVersion: result.engineVersion,
      weights: result.weights,
      filmIds: result.items.map((i) => i.filmId),
      llmUsed: parsedByLlm || (reworded?.size ?? 0) > 0,
    })
    .returning({ id: recommendationLog.id });

  const understood: Understood = { company: requestCompany(request, stated) };
  if (request.moodId) understood.moodId = request.moodId;
  if (request.maxRuntimeMin != null) understood.maxRuntimeMin = request.maxRuntimeMin;
  if (request.genres?.length) understood.genres = request.genres;
  if (seedId && views.has(seedId)) understood.seed = { filmId: seedId, title: title(seedId), year: views.get(seedId)!.year, modifiers };
  if (parsed?.person) understood.person = parsed.person;
  if (named && parsed?.series) understood.series = parsed.series;
  if (close) understood.didYouMean = { ...close, year: views.get(close.filmId)?.year ?? null };
  if (request.axisTarget && !request.moodId) understood.axes = request.axisTarget;
  if (request.years) understood.era = request.years;
  if (request.released) understood.releasedSince = request.released.from;
  if (parsed?.applied) understood.applied = parsed.applied;
  // Only ranked picks can be matched by meaning: a series, a "Did you mean" or unread text has none.
  if (parsed?.semantic && !named && !unclear) understood.semantic = true;
  if (parsed?.dropped) understood.dropped = parsed.dropped;
  if (request.includeDocumentaries) understood.includeDocumentaries = true;
  if (request.lesserKnown) understood.lesserKnown = true;
  if (unclear) understood.unclear = true;
  const rule = minorRule(viewer);
  if (rule.childAge != null) understood.suitability = 'child';
  else if (rule.teenAge != null) understood.suitability = 'teen';
  if (result.kidsFill) understood.kidsFill = result.kidsFill;
  // The never genres this request keeps, then the genres its text leaves out ("Not scary" already says horror).
  const never = stated ? activeNeverGenres(stated, request, (seedId && views.get(seedId)?.genres) || []) : [];
  const leftOut = (request.withoutGenres ?? []).filter((g) => !(g === 'horror' && parsed?.applied?.includes('not_scary')));
  const without = [...new Set([...never, ...leftOut])];
  if (without.length) understood.without = without;
  if (stated) {
    const ceiling = implicitRequest(request) ? ceilingOf(stated.intensity) : null;
    if (ceiling) understood.ceiling = ceiling;
  }

  return {
    requestId: log!.id,
    items,
    understood,
    engineVersion: result.engineVersion,
    catalogVersion: result.catalogVersion,
  };
}
