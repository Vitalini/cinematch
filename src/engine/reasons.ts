import { compareQids } from './filters.ts';
import { axisMatch, type Scored, type ScoringContext } from './score.ts';
import type { Candidate, Filters, RankContext, ReasonFact, RecommendInput } from './types.ts';
import { dot } from './vector.ts';

/** Cosine a pick needs with a liked film to name it: about the top 0.5% of film pairs in the catalog. */
export const SIMILAR_TO_LIKED_MIN = 0.62;
/** Liked films named per pick. */
const MAX_LIKED = 2;
/** Axis match a pick needs to claim the requested mood. */
export const MOOD_MATCH_MIN = 0.75;
export const ACCLAIM_MIN_QUALITY_PCT = 0.8;
export const HIDDEN_GEM_MAX_POP_PCT = 0.25;
export const HIDDEN_GEM_MIN_QUALITY_PCT = 0.6;

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Typed facts behind a pick, in a fixed order. Templates turn them into words later. */
export function reasonFacts(s: Scored, input: RecommendInput, ctx: ScoringContext, filters: Filters, refs: RankContext): ReasonFact[] {
  const c: Candidate = s.candidate;
  const { request, profile } = input;
  const out: ReasonFact[] = [];

  const liked = (refs.liked ?? [])
    .filter((l) => l.id !== c.id && profile.likedIds.has(l.id))
    .map((l) => ({ id: l.id, sim: dot(c.embedding, l.embedding) }))
    .filter((l) => l.sim >= SIMILAR_TO_LIKED_MIN)
    .sort((a, b) => b.sim - a.sim || compareQids(a.id, b.id))
    .slice(0, MAX_LIKED);
  if (liked.length > 0) out.push({ kind: 'similar_to_liked', filmIds: liked.map((l) => l.id) });

  if (request.seed && refs.seed) out.push({ kind: 'similar_to_seed', filmId: request.seed.filmId });

  if (request.moodId && ctx.target && c.mood && axisMatch(c.mood.axes, ctx.target) >= MOOD_MATCH_MIN) {
    out.push({ kind: 'mood_match', moodId: request.moodId, axes: c.mood.axes });
  }

  if (request.queryVector && !request.moodId) {
    const similarity = round2(dot(c.embedding, request.queryVector));
    const fitsAxes = ctx.textVector && ctx.target && c.mood && axisMatch(c.mood.axes, ctx.target) >= MOOD_MATCH_MIN;
    out.push(fitsAxes ? { kind: 'matches_request', similarity, axes: c.mood!.axes } : { kind: 'matches_request', similarity });
  }

  const quality = c.qualityPct ?? 0;
  if (quality >= ACCLAIM_MIN_QUALITY_PCT && (c.awardWins > 0 || c.criticScore != null)) {
    out.push(c.criticScore != null ? { kind: 'acclaim', criticScore: round2(c.criticScore), awardWins: c.awardWins } : { kind: 'acclaim', awardWins: c.awardWins });
  }

  if (filters.maxRuntimeMin != null && c.runtimeMin != null) {
    out.push({ kind: 'runtime_fit', minutes: c.runtimeMin, limit: filters.maxRuntimeMin });
  }

  if (c.popPct != null && c.popPct <= HIDDEN_GEM_MAX_POP_PCT && quality >= HIDDEN_GEM_MIN_QUALITY_PCT) {
    out.push({ kind: 'hidden_gem', popPct: round2(c.popPct) });
  }
  return out;
}
