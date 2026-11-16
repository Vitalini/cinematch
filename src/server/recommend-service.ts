import { z } from 'zod';
import { recommendationLog } from '../db/schema.ts';
import { MOODS } from '../engine/moods.ts';
import { DEFAULT_K, recommend } from '../engine/recommend.ts';
import type { Axes, Company, MoodId, RecommendRequest, SeedModifier } from '../engine/types.ts';
import { genreLabel } from '../i18n/index.ts';
import { llmExplain } from '../llm/explain.ts';
import { llmParseText } from '../llm/parse-query.ts';
import { filmViews, type FilmView } from './films.ts';
import { parseText, titleResolver } from './parse-text.ts';
import { loadProfile } from './profile.ts';
import { latestReactions } from './reactions.ts';
import { renderReasons } from './reason-templates.ts';
import type { Runtime } from './runtime.ts';

const qid = z.string().regex(/^Q\d+$/, 'expected a Wikidata QID');
const MOOD_IDS = MOODS.map((m) => m.id) as [MoodId, ...MoodId[]];
export const MODIFIERS = ['lighter', 'darker', 'shorter', 'faster', 'newer'] as const satisfies readonly SeedModifier[];
export const COMPANIES = ['solo', 'couple', 'kids'] as const satisfies readonly Company[];

/** The body of `POST /api/v1/recommend`. Free text is parsed on the server; its limits win over the form's. */
export const recommendBody = z
  .object({
    moodId: z.enum(MOOD_IDS).optional(),
    text: z.string().trim().min(1).max(300).optional(),
    maxRuntimeMin: z.number().int().min(30).max(400).optional(),
    company: z.enum(COMPANIES).default('solo'),
    seed: z.object({ filmId: qid, modifiers: z.array(z.enum(MODIFIERS)).max(4).default([]) }).strict().optional(),
    k: z.number().int().min(1).max(10).default(DEFAULT_K),
  })
  .strict();
export type RecommendBody = z.infer<typeof recommendBody>;

/** What the server took from the request, so the UI can show it back. */
export interface Understood {
  company: Company;
  moodId?: MoodId;
  maxRuntimeMin?: number;
  genres?: string[];
  seed?: { filmId: string; title: string; modifiers: SeedModifier[] };
  axes?: Partial<Axes>;
  includeDocumentaries?: boolean;
  lesserKnown?: boolean;
}

export interface Pick {
  film: FilmView;
  /** English reason lines, the strongest first. */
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
 * LLM on, it parses the text first; on any failure the rules parse it.
 */
async function engineRequest(rt: Runtime, body: RecommendBody): Promise<{ request: RecommendRequest; llmUsed: boolean }> {
  const base: RecommendRequest = { company: body.company, moodId: body.moodId, maxRuntimeMin: body.maxRuntimeMin, seed: body.seed, k: body.k };
  if (!body.text) return { request: base, llmUsed: false };
  const deps = { embedder: await rt.embedder(), resolveTitle: titleResolver(rt.db) };
  const viaLlm = rt.llm ? await llmParseText(body.text, rt.llm, deps) : null;
  const { request: parsed } = viaLlm ?? (await parseText(body.text, deps));
  return { request: { ...base, ...parsed, maxRuntimeMin: minDefined(body.maxRuntimeMin, parsed.maxRuntimeMin), k: body.k }, llmUsed: viaLlm != null };
}

/** Runs the engine for one profile, renders the reasons and logs the call. */
export async function recommendForProfile(rt: Runtime, profileId: string, body: RecommendBody): Promise<RecommendResponse> {
  const { request, llmUsed: parsedByLlm } = await engineRequest(rt, body);
  const profile = await loadProfile(rt.db, profileId);
  const result = await recommend({ request, profile, catalogVersion: rt.catalogVersion }, { source: rt.source });

  const referenced = result.items.flatMap((i) => i.reasons.flatMap((f) => (f.kind === 'similar_to_liked' ? f.filmIds : f.kind === 'similar_to_seed' ? [f.filmId] : [])));
  const seedId = request.seed?.filmId;
  const views = new Map((await filmViews(rt.db, [...new Set([...result.items.map((i) => i.filmId), ...referenced, ...(seedId ? [seedId] : [])])])).map((v) => [v.id, v]));
  const title = (id: string) => views.get(id)?.title ?? id;
  // Films on the watchlist keep that mark on their cards.
  const latest = result.items.length ? await latestReactions(rt.db, profileId, result.items.map((i) => i.filmId)) : [];
  const listed = new Set(latest.filter((r) => r.kind === 'watchlist').map((r) => r.film_id));
  const modifiers = request.seed?.modifiers ?? [];

  const items = result.items.flatMap((i) => {
    const film = views.get(i.filmId);
    return film ? [{ film, reasons: renderReasons(i.reasons, { title, modifiers }), score: i.score, onList: listed.has(i.filmId) }] : [];
  });
  // With the optional LLM on, the first reason line is reworded when the reworded line passes the fact check.
  const reworded = rt.llm ? await llmExplain(items.map(pickFacts), rt.llm) : null;
  for (const item of items) {
    const why = reworded?.get(item.film.id);
    if (why) item.reasons = [why, ...item.reasons.slice(1)];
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

  const understood: Understood = { company: request.company };
  if (request.moodId) understood.moodId = request.moodId;
  if (request.maxRuntimeMin != null) understood.maxRuntimeMin = request.maxRuntimeMin;
  if (request.genres?.length) understood.genres = request.genres;
  if (seedId && views.has(seedId)) understood.seed = { filmId: seedId, title: title(seedId), modifiers };
  if (request.axisTarget && !request.moodId) understood.axes = request.axisTarget;
  if (request.includeDocumentaries) understood.includeDocumentaries = true;
  if (request.lesserKnown) understood.lesserKnown = true;

  return {
    requestId: log!.id,
    items,
    understood,
    engineVersion: result.engineVersion,
    catalogVersion: result.catalogVersion,
  };
}
