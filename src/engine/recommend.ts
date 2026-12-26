import { createHash } from 'node:crypto';
import { implicitRequest, statedPrior } from './about.ts';
import { childrenRule } from './age.ts';
import { buildFilters, compareQids, familyFilm, passesFilters } from './filters.ts';
import { type Admits, byScore, CLOSE_MOODS, closeMoodFill, fillUnder, fitsMood, fullestOver, givingWay, inEras, type Caps, keepTastePick, keepsGenres, KIDS_FILL_BELOW, LEAD_POOL, moodFitSets, requestCaps, roomFor, seedGenres, selectDiverse, sharedGenreFirst, sharedMoodFirst, sharesMood, STATED_ERA_MIN, statedStart, wellFitting } from './mmr.ts';
import { closeToLiked, reasonFacts } from './reasons.ts';
import { catalogScale, type Scales, type SimilarityScale } from './scale.ts';
import { requestTarget, scoreCandidate, scoringContext, seedRules, type Scored, type ScoringContext } from './score.ts';
import type { Candidate, CandidateQuery, CandidateSource, Filters, MoodId, RankContext, RecommendInput, RecommendResult } from './types.ts';
import { dot, normalize } from './vector.ts';
import { DEFAULT_WEIGHTS, ENGINE_VERSION, type Weights } from './weights.ts';

export const DEFAULT_K = 5;

const ranked = (films: readonly Scored[]) => [...films].sort(byScore);
/** The films that pass `test` first; each group keeps its order. */
const partition = (films: readonly Scored[], test: (s: Scored) => boolean) => [...films.filter(test), ...films.filter((s) => !test(s))];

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
  const { picked, ctx, fill } = choose(eligible, input, filters, weights, known);
  // A prior term decided a pick when the ranking without that term leaves the pick out.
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
      reasons: reasonFacts(s, input, ctx, filters, known, {
        era: missing(withoutEra, s.candidate.id),
        lovedGenre: missing(withoutGenre, s.candidate.id),
        likedEra: missing(withoutStatedEra, s.candidate.id),
        withKids: missing(withoutKids, s.candidate.id),
      }, fill?.close.get(s.candidate.id)),
    })),
    ...(fill && picked.length > fill.fit ? { kidsFill: { fit: fill.fit, moods: [...new Set(fill.close.values())] } } : {}),
    engineVersion: ENGINE_VERSION,
    weights,
    catalogVersion: input.catalogVersion,
    inputHash: inputHash(input),
  };
}

type Known = RankContext & { liked: readonly Candidate[]; scales: Scales };
const requestK = (input: RecommendInput) => Math.max(0, Math.floor(input.request.k ?? DEFAULT_K));

/** Each step of the caps that give way, with the number of films it fills up to: the era cap for the whole list, the others for the films of one page only. */
const fillSteps = (caps: Caps, k: number) => givingWay(caps).map((loose, i) => ({ loose, size: i === 0 ? k : Math.min(k, DEFAULT_K) }));

/**
 * The picks of a request. Under a kids rule a mood request with fewer than `KIDS_FILL_BELOW`
 * eligible films that fit the mood ranks those first, then fills from the close moods
 * (`closeMoodFill`): `fill` holds how many picks fit and the close mood of each fill pick. While the
 * list is short, the caps give way (`fillSteps`), and at each step the films that fit the mood come
 * before those of the close moods; then any other eligible film ends the list.
 */
function choose(eligible: readonly Candidate[], input: RecommendInput, filters: Filters, weights: Weights, refs: Known): { picked: Scored[]; ctx: ScoringContext; fill?: { fit: number; close: Map<string, MoodId> } } {
  const { moodId } = input.request;
  if (moodId && childrenRule(filters)) {
    const fitting = eligible.filter((c) => fitsMood(c, moodId));
    if (fitting.length < KIDS_FILL_BELOW) {
      const k = requestK(input);
      const caps = requestCaps(input, weights, refs.seed);
      const first = pick(fitting, input, weights, refs, false);
      const all = ranked(eligible.map((c) => scoreCandidate(c, first.ctx)));
      const allFitting = all.filter((s) => fitsMood(s.candidate, moodId));
      const fits = [...first.picked];
      const fill = closeMoodFill(fits, all, moodId, k, caps);
      const taken = () => [...fits, ...fill.map((f) => f.scored)];
      const steps = fillSteps(caps, k);
      for (const { loose, size } of steps) {
        fits.push(...fillUnder(taken(), allFitting, size, loose));
        fill.push(...closeMoodFill(taken(), all, moodId, size, loose));
      }
      // With no film of the mood and none of a close one there is no order to keep: the list of any request, so the stated answers choose its lead.
      if (taken().length === 0) return { ...pick(eligible, input, weights, refs), fill: { fit: 0, close: new Map() } };
      const close = new Map(fill.map((f) => [f.scored.candidate.id, f.moodId]));
      const { loose, size } = steps.at(-1)!;
      return { picked: [...taken(), ...fillUnder(taken(), all, size, loose)], ctx: first.ctx, fill: { fit: fits.length, close } };
    }
  }
  return pick(eligible, input, weights, refs);
}

/**
 * The picks of one ranking over the eligible films, and the scoring context they came from. With
 * `fill` (the kids fill has one of its own) the best remaining films complete a list its caps left
 * short, as the caps give way (`fillSteps`), and the stated eras and intensity choose the lead and
 * the eras four of the first five (`statedStart`).
 */
function pick(eligible: readonly Candidate[], input: RecommendInput, weights: Weights, refs: Known, fill = true): { picked: Scored[]; ctx: ScoringContext } {
  const { scales, liked } = refs;
  const ctx = scoringContext(input, weights, refs.seed, scales);
  const k = requestK(input);
  const caps = requestCaps(input, weights, refs.seed);
  const sharedSeed = seedRules(input, refs.seed) ? refs.seed : null;
  // One scored film per candidate, so that the pools share their films.
  const scores = new Map(eligible.map((c) => [c, scoreCandidate(c, ctx)]));
  // A bare mood ranks only the films that fit it well, so taste orders them but never brings a
  // poor fit in; the set widens only when it leaves fewer than k picks under the caps.
  function* pools(): Generator<Scored[]> {
    for (const films of refs.seed && scales.seed ? seedNeighbourhoods(eligible, refs.seed, scales.seed) : [eligible]) {
      const scored = films.map((c) => scores.get(c)!);
      yield* ctx.focus === 'mood' ? moodFitSets(scored, familyOf(ctx)) : [scored];
    }
  }
  // Without the weight of the era term the answer has no say: `rank` finds this way what it decided.
  const eras = fill && ctx.stated && ctx.stated.eraWeight > 0 ? ctx.stated.eras : [];
  const calm = fill && implicitRequest(input.request) && input.profile.stated?.intensity === 'some_tension';
  const start = eras.length || calm ? statedStart(leadSet([...scores.values()], ctx), eras, calm, k, caps) : [];
  const select = (p: readonly Scored[], from?: readonly Scored[], admits?: Admits) =>
    sharedSeed ? sharedMoodFirst(p, sharedSeed, k, caps, from, admits) : selectDiverse(p, k, caps, from, admits);
  /** While the list is short its caps give way, and the films of `rest` fill it in their order. */
  const filled = (list: readonly Scored[], rest: readonly Scored[]) => {
    const out = [...list];
    if (fill) for (const { loose, size } of fillSteps(caps, k)) out.push(...fillUnder(out, rest, size, loose));
    return out;
  };
  if (refs.seed && seedGenres(refs.seed).length > 0) {
    const near = [...pools()];
    const byGenre = (list: readonly Scored[]) => partition(list, keepsGenres(refs.seed!));
    const picked = filled(sharedGenreFirst(near, refs.seed, k, DEFAULT_K, caps, select), byGenre(near.flatMap(ranked)));
    // The films that keep the seed's genres stand first, whatever neighbourhood or cap brought them in, and among these the ones that share a mood.
    return { picked: byGenre(sharedSeed ? partition(picked, sharesMood(sharedSeed)) : picked), ctx };
  }
  const { picked: capped, pool, widest } = fullestOver(pools(), k, (p) => select(p, start));
  // The films of the pool the picks came from first, then those of the widest pool.
  const diverse = filled(capped, [...ranked(pool), ...ranked(widest)]);
  // A request with content keeps its picks on the content; only a bare mood keeps a taste pick,
  // and only one from the same well-fitting set.
  const inFirst = (list: readonly Scored[]) => list.slice(0, DEFAULT_K).filter(inEras(eras)).length;
  const eraPicks = Math.min(STATED_ERA_MIN, inFirst(diverse));
  // A taste pick takes neither the place of a chosen lead nor one of the four in the eras.
  const keeps = (next: readonly Scored[]) => start.length === 0 || (next[0] === diverse[0] && inFirst(next) >= eraPicks);
  return { picked: ctx.focus === 'mood' ? keepTastePick(diverse, pool, liked, caps, (c, l) => closeToLiked(c, l, scales), keeps) : diverse, ctx };
}

/** The films the lead rule reads: the `LEAD_POOL` that fit the asked mood or feel best (`moodFitSets`), or the best by score when none is asked. */
const leadSet = (scored: readonly Scored[], ctx: ScoringContext) => (ctx.target ? moodFitSets(scored, familyOf(ctx))[1]! : wellFitting(scored, LEAD_POOL, 'score'));
/** The family group of the well-fitting sets, for a viewer whose kids lean. */
const familyOf = (ctx: ScoringContext) => (ctx.stated?.kidsWeight ? familyFilm : undefined);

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

/** How many times more neighbours each further read of `moreKeeping` asks for. */
const READ_FURTHER = 4;
/**
 * The films of the seed's closest tenth that keep its genres (`keepsGenres`) and stand behind the
 * first read, read only while the films so far cannot fill the first page under the caps.
 */
export async function moreKeeping(candidates: readonly Candidate[], seed: Candidate, scale: SimilarityScale, query: CandidateQuery, input: RecommendInput, weights: Weights, source: CandidateSource): Promise<Candidate[]> {
  if (seedGenres(seed).length === 0) return [];
  const [caps, keeps] = [requestCaps(input, weights, seed), keepsGenres(seed)];
  const want = Math.min(requestK(input), DEFAULT_K);
  const closest = (films: readonly Candidate[]) => films.filter((c) => dot(c.embedding, seed.embedding) >= scale.p90);
  const fills = (films: readonly Candidate[]) => roomFor([], films.map((candidate) => ({ candidate })).filter(keeps), want, caps) === want;
  let films = candidates;
  // A short answer, or one that left the closest tenth, has nothing behind it.
  for (let limit = query.limit; !fills(films) && films.length >= limit && closest(films).length === films.length; ) {
    limit *= READ_FURTHER;
    films = await source.candidates({ ...query, limit });
  }
  const read = new Set(candidates.map((c) => c.id));
  return closest(films).filter((candidate) => !read.has(candidate.id) && keeps({ candidate }));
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
  const refs = { seed: seed ?? null, liked: likedFilms, scales: await fetchScales(source, input, seed ?? null, likedFilms) };
  if (seed) {
    const more = await moreKeeping(candidates, seed, refs.scales.seed!, query, input, weights, source);
    if (more.length > 0) return rank([...candidates, ...more], input, weights, refs);
  }
  const result = rank(candidates, input, weights, refs);
  if (!result.kidsFill || !request.moodId) return result;
  // The kids fill ranks films that fit the close moods: fetch the films nearest to each of them too.
  const close = await Promise.all(CLOSE_MOODS[request.moodId].map(async (moodId) => source.candidates(await candidateQuery({ ...input, request: { ...request, moodId } }, weights, null, source))));
  return rank([...candidates, ...close.flat()], input, weights, refs);
}
