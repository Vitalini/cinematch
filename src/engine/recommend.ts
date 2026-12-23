import { createHash } from 'node:crypto';
import { statedPrior } from './about.ts';
import { childrenRule } from './age.ts';
import { buildFilters, compareQids, familyFilm, passesFilters } from './filters.ts';
import { FRESH_FIT_SET, freshMeasure, isFresh, keepsFreshPlace, qualifyingFresh } from './fresh.ts';
import { byScore, CLOSE_MOODS, closeMoodFill, closeToAny, fitsMood, fullestOver, inEras, keepFreshPlace, keepStatedEras, keepTastePick, KIDS_FILL_BELOW, moodFitSets, pastEraCap, requestCaps, selectDiverse, sharedMoodFirst, STATED_ERA_MIN, TASTE_PICK_MIN_LIKED, wellFitting, withoutEraCap } from './mmr.ts';
import { closeToLiked, reasonFacts } from './reasons.ts';
import { catalogScale, type Scales, type SimilarityScale } from './scale.ts';
import { requestTarget, scoreCandidate, scoringContext, seedRules, type Scored, type ScoringContext } from './score.ts';
import type { Candidate, CandidateQuery, CandidateSource, Filters, MoodId, RankContext, RecommendInput, RecommendResult } from './types.ts';
import { dot, normalize } from './vector.ts';
import { DEFAULT_WEIGHTS, ENGINE_VERSION, type Weights } from './weights.ts';

export const DEFAULT_K = 5;

const ranked = (films: readonly Scored[]) => [...films].sort(byScore);

/** JSON with sorted keys, sets as sorted arrays and typed arrays as plain arrays. */
function canonical(value: unknown): unknown {
  if (value instanceof Set) return [...value].map(String).sort();
  if (ArrayBuffer.isView(value)) return Array.from(value as unknown as ArrayLike<number>);
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/** SHA-256 of the canonical input JSON. */
export function inputHash(input: RecommendInput): string {
  return createHash('sha256').update(JSON.stringify(canonical(input))).digest('hex');
}

/**
 * Ranks candidates for one request. Pure and synchronous: the same input gives the same output,
 * whatever the order of `candidates`. `refs` carries the seed and the liked films, which the
 * candidate set may not contain.
 */
export function rank(candidates: readonly Candidate[], input: RecommendInput, weights: Weights = DEFAULT_WEIGHTS, refs: RankContext = {}): RecommendResult {
  const filters = buildFilters(input, refs.seed);
  const unique = new Map<string, Candidate>();
  for (const c of [...candidates].sort((a, b) => compareQids(a.id, b.id))) if (!unique.has(c.id)) unique.set(c.id, c);
  const liked = (refs.liked ?? []).filter((l) => input.profile.likedIds.has(l.id));
  const scales = completeScales(input, { ...refs, liked }, [...unique.values()]);
  const eligible = [...unique.values()].filter((c) => passesFilters(c, filters));
  const known = { ...refs, liked, scales };
  const chosen = choose(eligible, input, filters, weights, known);
  const { ctx } = chosen;
  const { picked, broughtIn } = placeFresh(chosen, eligible, input, filters, weights, known);
  const closeMoods = picked.flatMap((s) => chosen.close?.get(s.candidate.id) ?? []);
  // A prior term decided a pick when the ranking without that term leaves the pick out. The kept
  // place is no part of that comparison, so the other picks keep their reasons.
  const without = (applies: boolean | null | undefined, w: Partial<Weights>) =>
    applies ? new Set(choose(eligible, input, filters, { ...weights, ...w }, known).picked.map((s) => s.candidate.id)) : null;
  const withoutEra = without(ctx.age && ctx.age.eraWeight > 0, { ageEra: 0 });
  const withoutGenre = without(ctx.stated && ctx.stated.lovedGenres.length > 0 && ctx.stated.genreWeight > 0, { aboutGenre: 0 });
  const withoutStatedEra = without(ctx.stated && ctx.stated.eras.length > 0 && ctx.stated.eraWeight > 0, { aboutEra: 0 });
  const withoutKids = without(ctx.stated && ctx.stated.kidsWeight > 0, { aboutKids: 0 });
  const missing = (set: Set<string> | null, id: string) => set != null && !set.has(id);
  return {
    items: picked.map((s) => ({
      filmId: s.candidate.id,
      score: s.score,
      components: s.components,
      reasons: reasonFacts(s, input, ctx, filters, known, s === broughtIn ? { freshPlace: true } : {
        era: missing(withoutEra, s.candidate.id),
        lovedGenre: missing(withoutGenre, s.candidate.id),
        likedEra: missing(withoutStatedEra, s.candidate.id),
        withKids: missing(withoutKids, s.candidate.id),
      }, chosen.close?.get(s.candidate.id)),
    })),
    ...(closeMoods.length > 0 ? { kidsFill: { fit: picked.length - closeMoods.length, moods: [...new Set(closeMoods)] } } : {}),
    engineVersion: ENGINE_VERSION,
    weights,
    catalogVersion: input.catalogVersion,
    inputHash: inputHash(input),
  };
}

type Known = RankContext & { liked: readonly Candidate[]; scales: Scales };
interface Chosen {
  picked: Scored[];
  ctx: ScoringContext;
  /** Under the kids fill, the close mood of each fill pick. */
  close?: Map<string, MoodId>;
}
const requestK = (input: RecommendInput) => Math.max(0, Math.floor(input.request.k ?? DEFAULT_K));

/**
 * The picks of a request. Under a kids rule a mood request with fewer than `KIDS_FILL_BELOW`
 * eligible films that fit the mood ranks those first, then fills from the close moods
 * (`closeMoodFill`): `close` holds the close mood of each fill pick. When the era cap leaves that
 * list short, the films that fit the mood and then those of the close
 * moods fill it past the era cap.
 */
function choose(eligible: readonly Candidate[], input: RecommendInput, filters: Filters, weights: Weights, refs: Known): Chosen {
  const { moodId } = input.request;
  if (moodId && childrenRule(filters)) {
    const fitting = eligible.filter((c) => fitsMood(c, moodId));
    if (fitting.length < KIDS_FILL_BELOW) {
      const k = requestK(input);
      const caps = requestCaps(input, weights, refs.seed);
      const first = pick(fitting, input, weights, refs, false);
      const scored = eligible.map((c) => scoreCandidate(c, first.ctx));
      const fill = closeMoodFill(first.picked, scored, moodId, k, caps);
      const closePicks = () => fill.map((f) => f.scored);
      const fits = [...first.picked, ...pastEraCap([...first.picked, ...closePicks()], ranked(scored.filter((s) => fitsMood(s.candidate, moodId))), k, caps)];
      fill.push(...closeMoodFill([...fits, ...closePicks()], scored, moodId, k, withoutEraCap(caps)));
      const close = new Map(fill.map((f) => [f.scored.candidate.id, f.moodId]));
      return { picked: [...fits, ...closePicks()], ctx: first.ctx, close };
    }
  }
  return pick(eligible, input, weights, refs);
}

/**
 * The chosen picks with one place kept for a fresh film (`keepFreshPlace`), when the request date
 * is known and the request may keep one. The fresh films come from `refs.fresh` and from the
 * eligible films. Under the kids fill only films that fit the mood count. A film marked "not
 * this" never takes the place.
 */
function placeFresh({ picked, ctx, close }: Chosen, eligible: readonly Candidate[], input: RecommendInput, filters: Filters, weights: Weights, refs: Known): { picked: Scored[]; broughtIn: Scored | null } {
  const { today, request, profile } = input;
  if (!today || !keepsFreshPlace(input)) return { picked, broughtIn: null };
  const { moodId } = request;
  const inSet = (c: Candidate) => !close || !moodId || fitsMood(c, moodId);
  const pickedBy = new Map(picked.map((s) => [s.candidate.id, s]));
  const known = new Set(eligible.map((c) => c.id));
  const added = [...new Map((refs.fresh ?? []).map((c) => [c.id, c])).values()].filter((c) => !known.has(c.id) && passesFilters(c, filters));
  const fresh = [...eligible, ...added].filter((c) => isFresh(c.releaseDate, today) && inSet(c) && !profile.notThisIds.has(c.id));
  if (fresh.length === 0) return { picked, broughtIn: null };
  const fitting = wellFitting(eligible.filter(inSet).map((c) => scoreCandidate(c, ctx)), FRESH_FIT_SET);
  const measure = freshMeasure(ctx);
  const qualifying = qualifyingFresh(fresh.map((c) => pickedBy.get(c.id) ?? scoreCandidate(c, ctx)), fitting, measure);
  const eras = ctx.stated?.eras ?? [];
  const quotas = [
    ...(ctx.focus === 'mood' && refs.liked.length >= TASTE_PICK_MIN_LIKED ? [{ counts: closeToAny(refs.liked, (c, l) => closeToLiked(c, l, refs.scales)), min: 1 }] : []),
    ...(eras.length ? [{ counts: inEras(eras), min: STATED_ERA_MIN }] : []),
  ];
  return keepFreshPlace(picked, qualifying, measure, requestCaps(input, weights, refs.seed), quotas);
}

/**
 * The picks of one ranking over the eligible films, and the scoring context they came from. When
 * the era cap leaves fewer than k picks, the best remaining films that keep the other caps fill the
 * list (`fillPastEra`; the kids fill does this after its close moods).
 */
function pick(eligible: readonly Candidate[], input: RecommendInput, weights: Weights, refs: Known, fillPastEra = true): Chosen {
  const { scales, liked } = refs;
  const ctx = scoringContext(input, weights, refs.seed, scales);
  const k = requestK(input);
  const caps = requestCaps(input, weights, refs.seed);
  const sharedSeed = seedRules(input, refs.seed) ? refs.seed : null;
  // A bare mood ranks only the films that fit it well, so taste orders them but never brings a
  // poor fit in; the set widens only when it leaves fewer than k picks under the caps.
  function* pools(): Generator<Scored[]> {
    for (const films of refs.seed && scales.seed ? seedNeighbourhoods(eligible, refs.seed, scales.seed) : [eligible]) {
      const scored = films.map((c) => scoreCandidate(c, ctx));
      yield* ctx.focus === 'mood' ? moodFitSets(scored, ctx.stated?.kidsWeight ? familyFilm : undefined) : [scored];
    }
  }
  const { picked: capped, pool, widest } = fullestOver(pools(), k, (p) => (sharedSeed ? sharedMoodFirst(p, sharedSeed, k, caps) : selectDiverse(p, k, caps)));
  // Past the era cap, the films of the pool the picks came from first, then those of the widest pool.
  const diverse = fillPastEra ? [...capped, ...pastEraCap(capped, [...ranked(pool), ...ranked(widest)], k, caps)] : capped;
  // A request with content keeps its picks on the content; only a bare mood keeps a taste pick,
  // and only one from the same well-fitting set.
  const picked = ctx.focus === 'mood' ? keepTastePick(diverse, pool, liked, caps, (c, l) => closeToLiked(c, l, scales)) : diverse;
  // Eras stated in "About you" keep at least three picks on an implicit request, from the same set.
  return { picked: ctx.stated?.eras.length ? keepStatedEras(picked, pool, ctx.stated.eras, caps) : picked, ctx };
}

/** The first well-fitting set `rank` forms for a bare mood request without a seed or liked films, over `candidates`. */
export function firstWellFitting(candidates: readonly Candidate[], input: RecommendInput, weights: Weights = DEFAULT_WEIGHTS): Scored[] {
  const filters = buildFilters(input);
  const ctx = scoringContext(input, weights);
  return wellFitting(candidates.filter((c) => passesFilters(c, filters)).map((c) => scoreCandidate(c, ctx)));
}

/**
 * Catalog quantiles of the seed's scale that bound its neighbourhood, the narrowest first. A
 * modifier (lighter, darker, shorter, faster, newer) filters inside the seed's closest films
 * instead of replacing them with any film that passes the bound; the engine widens the bound
 * only when the narrower one leaves fewer than k picks.
 */
export const SEED_NEIGHBOURHOOD = ['p99', 'p90'] as const;

/** The seed's neighbourhoods within `films`, the narrowest first and ending with all of them. */
export function seedNeighbourhoods(films: readonly Candidate[], seed: Candidate, scale: SimilarityScale): Candidate[][] {
  return [...SEED_NEIGHBOURHOOD.map((q) => films.filter((c) => dot(c.embedding, seed.embedding) >= scale[q])), [...films]];
}

/** The scales `refs` carries, with any missing one measured over `films` (the candidates). */
function completeScales(input: RecommendInput, refs: RankContext & { liked: readonly Candidate[] }, films: readonly Candidate[]): Scales {
  const s = refs.scales ?? {};
  const { taste } = input.profile;
  const { queryVector } = input.request;
  return {
    taste: s.taste ?? (taste ? catalogScale(films, taste) : undefined),
    query: s.query ?? (queryVector ? catalogScale(films, queryVector) : undefined),
    seed: s.seed ?? (refs.seed ? catalogScale(films, refs.seed.embedding, true) : undefined),
    liked: new Map(refs.liked.map((l) => [l.id, s.liked?.get(l.id) ?? catalogScale(films, l.embedding, true)])),
  };
}

/** Fetches the catalog scale of every reference vector of a request in one call. */
export async function fetchScales(source: CandidateSource, input: RecommendInput, seed: Candidate | null, liked: readonly Candidate[]): Promise<Scales> {
  const { taste } = input.profile;
  const { queryVector } = input.request;
  const refs: Array<{ key: string; vector: Float32Array; film: boolean }> = [];
  if (taste) refs.push({ key: 'taste', vector: taste, film: false });
  if (queryVector) refs.push({ key: 'query', vector: queryVector, film: false });
  if (seed) refs.push({ key: 'seed', vector: seed.embedding, film: true });
  for (const l of liked) refs.push({ key: `liked:${l.id}`, vector: l.embedding, film: true });
  const got = new Map((await source.similarityScales(refs)).map((s, i) => [refs[i]!.key, s]));
  return {
    taste: got.get('taste'),
    query: got.get('query'),
    seed: got.get('seed'),
    liked: new Map(liked.map((l) => [l.id, got.get(`liked:${l.id}`)!])),
  };
}

/**
 * The retrieval vector: the seed's embedding when there is a seed, else the intent (the free-text
 * vector or the mood centroid), so a profile never pulls a request's candidates away from what
 * was asked; taste orders them later. With no intent it is the taste vector alone, or null.
 */
export function retrievalVector(input: RecommendInput, seed: Candidate | null, centroid: Float32Array | null): Float32Array | null {
  if (seed) return seed.embedding;
  const intent = input.request.queryVector ?? centroid;
  const { taste } = input.profile;
  return intent ? normalize(intent) : taste ? normalize(taste) : null;
}

/**
 * What the engine asks the candidate source for: the nearest films to the retrieval vector and,
 * except for a seed (whose neighbourhood is the nearest half), the best axis matches.
 */
export async function candidateQuery(input: RecommendInput, weights: Weights, seed: Candidate | null, source: CandidateSource): Promise<CandidateQuery> {
  const { request } = input;
  const centroid = request.moodId && !request.queryVector && !request.seed ? await source.moodCentroid(request.moodId) : null;
  return {
    vector: retrievalVector(input, seed, centroid),
    target: request.seed ? null : requestTarget(input, seed),
    moodId: request.moodId ?? null,
    filters: buildFilters(input, seed),
    limit: weights.candidatesPerHalf,
  };
}

/** Fetches candidates from `source` and ranks them. */
export async function recommend(input: RecommendInput, deps: { source: CandidateSource; weights?: Weights }): Promise<RecommendResult> {
  const { source } = deps;
  const weights = deps.weights ?? DEFAULT_WEIGHTS;
  const { request, profile } = input;
  const [seed] = request.seed ? await source.films([request.seed.filmId]) : [];
  const liked = profile.likedIds.size > 0 ? await source.films([...profile.likedIds].sort(compareQids)) : [];
  const query = await candidateQuery(input, weights, seed ?? null, source);
  // With the kids lean the candidates also hold what a child's own profile would get, so the
  // family films that fit the mood best are there for the family group of `moodFitSets`.
  const kids = profile.stated != null && (statedPrior(profile.stated, request, profile.ratedCount, weights)?.kidsWeight ?? 0) > 0;
  const candidates = [...(await source.candidates(query)), ...(kids ? await source.candidates({ ...query, filters: { ...query.filters, kids: true } }) : [])];
  const likedFilms = liked.filter((l) => profile.likedIds.has(l.id));
  const fresh = input.today && keepsFreshPlace(input) ? await source.freshCandidates(query, input.today) : [];
  const refs = { seed: seed ?? null, liked: likedFilms, fresh, scales: await fetchScales(source, input, seed ?? null, likedFilms) };
  const result = rank(candidates, input, weights, refs);
  if (!result.kidsFill || !request.moodId) return result;
  // The kids fill ranks films that fit the close moods: fetch the films nearest to each of them too.
  const close = await Promise.all(CLOSE_MOODS[request.moodId].map(async (moodId) => source.candidates(await candidateQuery({ ...input, request: { ...request, moodId } }, weights, null, source))));
  return rank([...candidates, ...close.flat()], input, weights, refs);
}
