import { z } from 'zod';
import { recommendationLog } from '../db/schema.ts';
import { COMPANIES } from '../engine/about.ts';
import { MODIFIERS } from '../engine/modifiers.ts';
import { MOOD_IDS } from '../engine/moods.ts';
import { DEFAULT_K, recommend } from '../engine/recommend.ts';
import type { RecommendProfile } from '../engine/types.ts';
import { genreLabel } from '../i18n/index.ts';
import { leadAt, llmExplain, type PickFacts } from '../llm/explain.ts';
import { llmParseText } from '../llm/parse-query.ts';
import { originReady } from '../data/wikidata/origin.ts';
import { isConditionId } from './conditions.ts';
import { filmViews, type FilmView } from './films.ts';
import { catalogKnowsAWord } from './parse-text.ts';
import { loadAboutYou, statedOf } from './about-store.ts';
import { admittedFor } from './lookup-rule.ts';
import { loadProfile, viewerOf, type EarlierRating } from './profile.ts';
import { RATED_KINDS, SEEN_KINDS } from './rating.ts';
import { profileMarks, type LoggedLines } from './reactions.ts';
import { KEY_RE, opening, type TitleMark } from './reason-line.ts';
import { recommendCore, type CoreAnswer, type CoreBody, type Understood } from './recommend-core.ts';
import { requestDay } from './request-day.ts';
import { REQUEST_PARTS, type Removal } from './request-parts.ts';
import type { Runtime } from './runtime.ts';
import { withProfile } from './session.ts';
import { MAX_REQUEST } from './text-limits.ts';

/** A Wikidata QID; the length cap keeps a long digit string out of the regex and the query. */
const qid = z.string().max(16).regex(/^Q\d+$/, 'expected a Wikidata QID');

/** A part of the request, or one of its conditions by the id that `understood.conditions` gives. */
const removal = z.union([z.enum(REQUEST_PARTS), z.string().max(320).refine(isConditionId)]) as z.ZodType<Removal>;
/** Every part, and more conditions than a text of 300 characters can hold. */
const MAX_DROP = REQUEST_PARTS.length + 60;

/** From this many rated films on, a person has often seen the best-known films already. */
const OFFER_LESS_KNOWN_FROM = 20;

/** The most film ids one request may exclude: twenty pages of five. */
export const MAX_EXCLUDE = 100;

/**
 * The body of `POST /api/v1/recommend`. Free text is parsed on the server; its limits win over the
 * form's. Without a company (in the body or the text) the "About you" answers preset it. `exclude`
 * lists the films the client has shown in this chain of pages ("Five more"); the server keeps no
 * chain, so the next page is the same request with every shown film excluded. `drop` lists the
 * parts and the conditions of the request the person took back: the text is read as before, then those are left
 * out; what the form names stays. `familiarity` asks for less widely known films only. `taken`
 * names the cards that stay on the page, and those an Undo can bring back, by the keys of their
 * lines, so a new card says something else.
 * It never reaches the engine or the log.
 */
export const recommendBody = z
  .object({
    moodId: z.enum(MOOD_IDS).optional(),
    text: z.string().trim().min(1).max(MAX_REQUEST).optional(),
    maxRuntimeMin: z.number().int().min(30).max(400).optional(),
    company: z.enum(COMPANIES).optional(),
    familiarity: z.literal('less').optional(),
    seed: z.object({ filmId: qid, modifiers: z.array(z.enum(MODIFIERS)).max(4).default([]) }).strict().optional(),
    k: z.number().int().min(1).max(10).default(DEFAULT_K),
    exclude: z.array(qid).max(MAX_EXCLUDE).optional(),
    drop: z.array(removal).max(MAX_DROP).optional(),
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
      .array(z.object({ filmId: qid, kind: z.enum(SEEN_KINDS).nullable(), rating: z.number().int().min(1).max(10).nullable() }).strict())
      .min(1)
      .max(100),
  })
  .strict();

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
  /** The logged request, or null when no profile keeps it. */
  requestId: string | null;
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

/** The profile the engine reads: the reactions (with `earlier` ratings put back), the viewer and the "About you" answers. */
export async function engineProfile(rt: Runtime, profileId: string, earlier?: readonly EarlierRating[]): Promise<RecommendProfile> {
  const [stored, { birthYear, about }] = await Promise.all([loadProfile(rt.db, profileId, earlier), loadAboutYou(rt.db, profileId)]);
  const viewer = viewerOf(birthYear);
  const stated = statedOf(about);
  return { ...stored, ...(viewer && { viewer }), ...(stated && { stated }) };
}

/** How many answered requests the runtime keeps. The second ranking comes right after the first. */
const ANSWERED_KEPT = 20;

/**
 * The shown films of an answered request that the same request does not give with the `earlier`
 * ratings, without those the age rule refuses by now; null when the request is not this profile's or
 * is no longer kept. It only ranks: nothing is rendered, stored or logged, and no language model is called.
 */
export async function changedByRatings(rt: Runtime, profileId: string, requestId: string, earlier: readonly EarlierRating[]): Promise<string[] | null> {
  const answered = rt.answered.get(requestId);
  if (answered?.profileId !== profileId) return null;
  const profile = await engineProfile(rt, profileId, earlier);
  const { items } = await recommend({ request: answered.request, profile, catalogVersion: rt.catalogVersion, today: answered.today }, { source: rt.source });
  const without = new Set(items.map((i) => i.filmId));
  const allowed = await admittedFor(rt, profile.viewer, answered.request.company === 'kids');
  return answered.filmIds.filter((id) => !without.has(id) && (allowed?.has(id) ?? true));
}

/**
 * Answers one request over the catalogue of `rt`, under the age rule of its profile: the app and
 * the command line both ask here, so they give the same picks. It stores and logs nothing.
 */
export async function answerRequest(rt: Runtime, body: CoreBody, readProfile: () => Promise<RecommendProfile>, today: string): Promise<CoreAnswer<FilmView>> {
  const { llm } = rt;
  let viewer: RecommendProfile['viewer'];
  return recommendCore(
    {
      // A catalogue refresh can replace both while the text is read.
      get source() {
        return rt.source;
      },
      get catalogVersion() {
        return rt.catalogVersion;
      },
      embedder: rt.embedder,
      searchIndex: rt.searchIndex,
      films: (ids) => filmViews(rt.db, ids, today),
      knowsWord: (words, only) => catalogKnowsAWord(rt.db, words, only),
      originReady: () => originReady(rt.db),
      ...(llm && { parseFirst: (text, deps) => llmParseText(text, llm, deps) }),
    },
    {
      body,
      async profile() {
        const profile = await readProfile();
        viewer = profile.viewer;
        return profile;
      },
      today,
      // The answer names no film that the picks refuse to a viewer under 18.
      allowed: (company) => admittedFor(rt, viewer, company === 'kids'),
      refuseSeries: true,
    },
  );
}

/**
 * Runs the engine for one profile, renders the reasons and logs the call. The year of birth and
 * the "About you" answers are read here for each call and reach only the engine and the
 * response's reason lines and chips: never the log or the LLM. For `NO_PROFILE`, and for a profile
 * deleted in the meantime, the picks are answered and nothing is kept.
 */
export async function recommendForProfile(rt: Runtime, profileId: string, body: RecommendBody): Promise<RecommendResponse> {
  const today = requestDay();
  const { llm } = rt;
  const { request, result, picks, understood, parsedFirst } = await answerRequest(rt, body, () => engineProfile(rt, profileId), today);
  // Films on the watchlist keep that mark on their cards.
  const marks = result.items.length ? await profileMarks(rt.db, profileId) : [];
  const listed = new Set(marks.filter((r) => r.kind === 'watchlist').map((r) => r.film_id));
  const rated = marks.filter((r) => (RATED_KINDS as readonly string[]).includes(r.kind)).length;
  if (rated >= OFFER_LESS_KNOWN_FROM && !request.lesserKnown && !body.taken) understood.offerLessKnown = true;
  const items = picks.map(({ film, line, reasons, score }): Pick => ({ film, why: line.why, whyKey: line.key, ...(line.title && { whyTitle: line.title }), reasons, score, onList: listed.has(film.id) }));
  // With the optional LLM on, a card line is reworded when the reworded line keeps its lead and
  // passes the fact check. A line that carries the viewer's own answers is never sent.
  const rewordable = items.flatMap((pick, n) => (picks[n]!.line.lead.length && !picks[n]!.line.private ? [{ pick, lead: picks[n]!.line.lead }] : []));
  const reworded = llm ? await llmExplain(rewordable.map((r) => pickFacts(r.pick, r.lead)), llm) : null;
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
  const saved: LoggedLines = Object.fromEntries(items.flatMap(({ film, why, whyTitle }, n) => (picks[n]!.line.private ? [] : [[film.id, { why, ...(whyTitle && { whyTitle }) }]])));
  const logged = { ...request, queryVector: undefined, text: body.text, lines: saved };
  const filmIds = result.items.map((i) => i.filmId);
  const kept = await withProfile(rt.db, profileId, async (tx) => {
    const [log] = await tx
      .insert(recommendationLog)
      .values({ profileId, request: logged, engineVersion: result.engineVersion, weights: result.weights, filmIds, llmUsed: parsedFirst || anyReworded })
      .returning({ id: recommendationLog.id });
    // Set under the lock, so a delete that waits for it also forgets this answer.
    if (filmIds.length) {
      rt.answered.set(log!.id, { profileId, request, today, filmIds });
      if (rt.answered.size > ANSWERED_KEPT) rt.answered.delete(rt.answered.keys().next().value!);
    }
    return log!.id;
  });

  return {
    requestId: kept?.value ?? null,
    items,
    understood,
    engineVersion: result.engineVersion,
    catalogVersion: result.catalogVersion,
  };
}
