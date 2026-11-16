import { createHash } from 'node:crypto';
import { buildFilters, compareQids, passesFilters } from './filters.ts';
import { keepTastePick, selectDiverse } from './mmr.ts';
import { closeToLiked, reasonFacts } from './reasons.ts';
import { catalogScale, type Scales } from './scale.ts';
import { requestTarget, scoreCandidate, scoringContext } from './score.ts';
import type { Candidate, CandidateSource, RankContext, RecommendInput, RecommendResult } from './types.ts';
import { normalize } from './vector.ts';
import { DEFAULT_WEIGHTS, ENGINE_VERSION, tasteAlpha, type Weights } from './weights.ts';

export const DEFAULT_K = 5;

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
  const ctx = scoringContext(input, weights, refs.seed, scales);
  const scored = [...unique.values()].filter((c) => passesFilters(c, filters)).map((c) => scoreCandidate(c, ctx));
  const k = Math.max(0, Math.floor(input.request.k ?? DEFAULT_K));
  const picked = keepTastePick(selectDiverse(scored, k, weights), scored, liked, weights, (c, l) => closeToLiked(c, l, scales));
  return {
    items: picked.map((s) => ({ filmId: s.candidate.id, score: s.score, components: s.components, reasons: reasonFacts(s, input, ctx, filters, { ...refs, liked, scales }) })),
    engineVersion: ENGINE_VERSION,
    weights,
    catalogVersion: input.catalogVersion,
    inputHash: inputHash(input),
  };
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
 * The retrieval vector: the seed's embedding when there is a seed, else
 * `normalize(alpha * taste + (1 - alpha) * intent)` with the free-text vector or the mood
 * centroid as the intent. With no intent it is the taste vector alone, or null.
 */
export function retrievalVector(input: RecommendInput, weights: Weights, seed: Candidate | null, centroid: Float32Array | null): Float32Array | null {
  if (seed) return seed.embedding;
  const { taste, ratedCount } = input.profile;
  const intent = input.request.queryVector ?? centroid;
  if (!intent) return taste ? normalize(taste) : null;
  if (!taste) return normalize(intent);
  const alpha = tasteAlpha(weights, ratedCount, true);
  return normalize(intent.map((v, i) => alpha * taste[i]! + (1 - alpha) * v));
}

/** Fetches candidates from `source` and ranks them. */
export async function recommend(input: RecommendInput, deps: { source: CandidateSource; weights?: Weights }): Promise<RecommendResult> {
  const { source } = deps;
  const weights = deps.weights ?? DEFAULT_WEIGHTS;
  const { request, profile } = input;
  const [seed] = request.seed ? await source.films([request.seed.filmId]) : [];
  const centroid = request.moodId && !request.queryVector && !request.seed ? await source.moodCentroid(request.moodId) : null;
  const liked = profile.likedIds.size > 0 ? await source.films([...profile.likedIds].sort(compareQids)) : [];
  const candidates = await source.candidates({
    vector: retrievalVector(input, weights, seed ?? null, centroid),
    target: requestTarget(input, seed),
    moodId: request.moodId ?? null,
    filters: buildFilters(input, seed),
    limit: weights.candidatesPerHalf,
  });
  const likedFilms = liked.filter((l) => profile.likedIds.has(l.id));
  return rank(candidates, input, weights, { seed: seed ?? null, liked: likedFilms, scales: await fetchScales(source, input, seed ?? null, likedFilms) });
}
