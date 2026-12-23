import { eraOf } from './about.ts';
import { compareQids } from './filters.ts';
import type { Scales, SimilarityScale } from './scale.ts';
import { axisMatch, type Scored, type ScoringContext } from './score.ts';
import type { Candidate, Filters, MoodId, RankContext, ReasonFact, RecommendInput } from './types.ts';
import { dot } from './vector.ts';

/**
 * True when `c` is among the closest films to the liked film `l`: its cosine reaches the liked
 * film's own 99.5th catalog percentile (about its 60 nearest films in a 12,000-film catalog).
 * A film that is merely close to the profile as a whole names no liked film.
 */
export function closeToLiked(c: Pick<Candidate, 'embedding'>, l: Candidate, scales: Scales): boolean {
  const s = scales.liked?.get(l.id);
  return s != null && dot(c.embedding, l.embedding) >= s.p995;
}
/** The liked film a pick is closest to, by how far it reaches into that film's own neighbourhood; null when none is close. */
export function closestLiked(c: Candidate, liked: readonly Candidate[], scales: Scales): string | null {
  let best: { id: string; margin: number } | null = null;
  for (const l of liked) {
    const s = scales.liked?.get(l.id);
    const cos = dot(c.embedding, l.embedding);
    if (l.id === c.id || !s || cos < s.p995) continue;
    const margin = (cos - s.p995) / Math.max(s.max - s.p995, 1e-9);
    if (!best || margin > best.margin || (margin === best.margin && compareQids(l.id, best.id) < 0)) best = { id: l.id, margin };
  }
  return best?.id ?? null;
}

/**
 * A pick claims a request's text or seed only when it is among the reference's closest 1% of
 * the catalog; the other picks fit through their genre, mood or axes and say so instead.
 */
export const CLOSE_QUANTILE = 'p99' as const;
const isClose = (c: Candidate, v: Float32Array, s: SimilarityScale | undefined) => s != null && dot(c.embedding, v) >= s[CLOSE_QUANTILE];
/** Axis match a pick needs to claim the requested mood. */
export const MOOD_MATCH_MIN = 0.75;
export const ACCLAIM_MIN_QUALITY_PCT = 0.8;
export const HIDDEN_GEM_MAX_POP_PCT = 0.25;
export const HIDDEN_GEM_MIN_QUALITY_PCT = 0.6;

const round2 = (x: number) => Math.round(x * 100) / 100;

/** What brought a pick in: the kept place for a fresh film, or a prior term without which the ranking leaves it out. */
export interface DecidedBy {
  freshPlace?: boolean;
  era?: boolean;
  lovedGenre?: boolean;
  likedEra?: boolean;
  withKids?: boolean;
}

/**
 * Typed facts behind a pick, in a fixed order. Templates turn them into words later. The release
 * day comes first, and only for the film the kept place brought in. A prior term
 * that decided the pick (`decided`) and is positive for it adds its fact at the end: the loved
 * genre, the liked era, watching with kids, then the era of the viewer's formative years. A kids
 * fill pick (`closeMood`) names the close mood it fits in place of the requested mood.
 */
export function reasonFacts(s: Scored, input: RecommendInput, ctx: ScoringContext, filters: Filters, refs: RankContext, decided: DecidedBy = {}, closeMood?: MoodId): ReasonFact[] {
  const c: Candidate = s.candidate;
  const { request, profile } = input;
  const out: ReasonFact[] = [];

  if (decided.freshPlace && c.releaseDate) out.push({ kind: 'release', date: c.releaseDate });

  const scales = refs.scales ?? {};
  const liked = closestLiked(c, (refs.liked ?? []).filter((l) => profile.likedIds.has(l.id)), scales);
  if (liked) out.push({ kind: 'similar_to_liked', filmIds: [liked] });

  if (request.seed && refs.seed && isClose(c, refs.seed.embedding, scales.seed)) out.push({ kind: 'similar_to_seed', filmId: request.seed.filmId });

  // A kids fill pick fits a close mood, not the requested one, and says which.
  if (closeMood) out.push({ kind: 'close_mood', moodId: closeMood });
  else if (request.moodId && ctx.target && c.mood && axisMatch(c.mood.axes, ctx.target) >= MOOD_MATCH_MIN) {
    out.push({ kind: 'mood_match', moodId: request.moodId, axes: c.mood.axes });
  }

  if (request.queryVector && !request.moodId) {
    const similarity = round2(dot(c.embedding, request.queryVector));
    const fitsAxes = ctx.textVector && ctx.target && c.mood && axisMatch(c.mood.axes, ctx.target) >= MOOD_MATCH_MIN;
    if (fitsAxes) out.push({ kind: 'matches_request', similarity, axes: c.mood!.axes });
    else if (isClose(c, request.queryVector, scales.query)) out.push({ kind: 'matches_request', similarity });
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

  const lovedGenre = ctx.stated?.lovedGenres.find((g) => c.genres.includes(g));
  if (decided.lovedGenre && lovedGenre && (s.components.statedGenre ?? 0) > 0) out.push({ kind: 'loved_genre', genre: lovedGenre });
  const era = eraOf(c.year);
  if (decided.likedEra && era && (s.components.statedEra ?? 0) > 0) out.push({ kind: 'liked_era', era });
  if (decided.withKids && (s.components.withKids ?? 0) > 0) out.push({ kind: 'with_kids' });
  if (decided.era && (s.components.era ?? 0) > 0) out.push({ kind: 'era_fit' });
  return out;
}
