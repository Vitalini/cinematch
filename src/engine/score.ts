import { AXES, MOODS, normalisePoint } from './moods.ts';
import type { Axes, Candidate, Components, MoodId, RecommendInput, SeedModifier } from './types.ts';
import { dot } from './vector.ts';
import { effectiveWeights, tasteAlpha, type Weights } from './weights.ts';

/** Axis shift per seed modifier, on top of the hard bounds in `seedAxisBounds`. `shorter` and `newer` change only the filters. */
const MODIFIER_SHIFT: Record<SeedModifier, Partial<Axes>> = {
  lighter: { tone: -0.25, intensity: -0.25 },
  darker: { tone: 0.25 },
  faster: { pace: 0.25 },
  shorter: {},
  newer: {},
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/**
 * Film-to-taste cosines sit between about 0.45 (1st percentile) and 0.8 in this embedding space,
 * so `(cos + 1) / 2` barely moved. The taste component rescales the cosine from this floor to 1.
 */
export const TASTE_COS_FLOOR = 0.45;
export const tasteSimilarity = (cos: number) => clamp01((cos - TASTE_COS_FLOOR) / (1 - TASTE_COS_FLOOR));
/** Scores and components are compared at this precision so float noise never reorders films. */
export const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

export function moodTarget(moodId: MoodId): Axes {
  const mood = MOODS.find((m) => m.id === moodId);
  if (!mood) throw new Error(`Unknown mood: ${moodId}`);
  return normalisePoint(mood.target);
}

/** Axes present in a target, in the fixed axis order. */
export const targetAxes = (t: Partial<Axes>) => AXES.filter((k) => t[k] != null);

/** `1 - (mean absolute difference over the target's axes)`, in [0, 1]. With all four axes it is `1 - sum / 4`. */
export function axisMatch(a: Axes, b: Partial<Axes>): number {
  const keys = targetAxes(b);
  return keys.length ? 1 - keys.reduce((s, k) => s + Math.abs(a[k] - b[k]!), 0) / keys.length : 0;
}

/**
 * Query-to-film cosines (query prefix against film text) sit between about 0.3 (1st percentile)
 * and 0.6 (best match). The topical term rescales the cosine over that span.
 */
export const TEXT_COS_FLOOR = 0.35;
export const TEXT_COS_CEIL = 0.6;
export const textSimilarity = (cos: number) => clamp01((cos - TEXT_COS_FLOOR) / (TEXT_COS_CEIL - TEXT_COS_FLOOR));
/** Share of the text similarity in the mood component when the text names a genre or topic. */
export const TOPIC_SHARE = 0.5;

/** Share of the axis match when free text maps onto the axes; the rest is the text similarity. */
export const AXIS_TEXT_SHARE = 0.6;

/**
 * Share of the axis match in the mood component of a named mood; the rest is the film's mood
 * fit. Axes alone cannot tell a horror film from a war film (both dark and intense), so the
 * fit, which measures what the film is about, carries half.
 */
export const MOOD_AXIS_SHARE = 0.5;

/**
 * Share of the axis match for a "like X" request; the rest is the film's similarity to the seed.
 * Axes alone match a space horror to any dark, intense film, so the seed's content carries half.
 */
export const SEED_AXIS_SHARE = 0.5;

/** Mood component against an axis target: axis match, mixed with the mood fit when a mood is named. */
export function targetMatch(mood: NonNullable<Candidate['mood']>, target: Partial<Axes>, moodId: MoodId | null): number {
  const match = axisMatch(mood.axes, target);
  return moodId ? MOOD_AXIS_SHARE * match + (1 - MOOD_AXIS_SHARE) * (mood.fits[moodId] ?? 0) : match;
}

/** The axis target of a request: the seed's axes shifted by its modifiers, else the mood's target, else the text's axes. */
export function requestTarget(input: RecommendInput, seed?: Candidate | null): Partial<Axes> | null {
  const { request } = input;
  if (request.seed && seed?.mood) {
    const t = { ...seed.mood.axes };
    for (const m of request.seed.modifiers) for (const [k, d] of Object.entries(MODIFIER_SHIFT[m])) t[k as keyof Axes] = clamp01(t[k as keyof Axes] + d);
    return t;
  }
  if (request.moodId) return moodTarget(request.moodId);
  return request.axisTarget && targetAxes(request.axisTarget).length ? request.axisTarget : null;
}

/** Everything about a request that is the same for every candidate. */
export interface ScoringContext {
  taste: Float32Array | null;
  moodId: MoodId | null;
  target: Partial<Axes> | null;
  /** Compared by cosine when there is no axis target: the free-text vector, else a seed without axes. */
  moodVector: Float32Array | null;
  /** Free text that maps onto the axes: mixed into the mood component next to the axis match. */
  textVector: Float32Array | null;
  /** Free text that names a genre or topic: its similarity carries `TOPIC_SHARE` of the mood component. */
  topicVector: Float32Array | null;
  /** The seed's embedding for a "like X" request with an axis target. */
  seedVector: Float32Array | null;
  weights: Components;
  notThisIds: ReadonlySet<string>;
  notThisPenalty: number;
}

export function scoringContext(input: RecommendInput, weights: Weights, seed?: Candidate | null): ScoringContext {
  const { request, profile } = input;
  const target = requestTarget(input, seed);
  const moodVector = target ? null : (request.queryVector ?? (request.seed ? (seed?.embedding ?? null) : null));
  const hasMood = target != null || moodVector != null;
  const topicVector = request.genres?.length && !request.seed ? (request.queryVector ?? null) : null;
  const textVector = target && !request.moodId && !request.seed && !topicVector ? (request.queryVector ?? null) : null;
  return {
    taste: profile.taste,
    moodId: request.moodId ?? null,
    target,
    moodVector,
    textVector,
    topicVector,
    seedVector: target && request.seed ? (seed?.embedding ?? null) : null,
    weights: effectiveWeights(weights, tasteAlpha(weights, profile.ratedCount, profile.taste != null), hasMood, request.lesserKnown === true),
    notThisIds: profile.notThisIds,
    notThisPenalty: weights.notThisPenalty,
  };
}

/** The four score components of a film, each in [0, 1]. */
function components(c: Candidate, ctx: ScoringContext): Components {
  const taste = ctx.taste ? tasteSimilarity(dot(c.embedding, ctx.taste)) : 0.5;
  let mood = 0.5;
  const topic = ctx.topicVector ? textSimilarity(dot(c.embedding, ctx.topicVector)) : null;
  if (ctx.target && c.mood) {
    mood = targetMatch(c.mood, ctx.target, ctx.moodId);
    if (topic != null) mood = (1 - TOPIC_SHARE) * mood + TOPIC_SHARE * topic;
    if (ctx.textVector) mood = AXIS_TEXT_SHARE * mood + (1 - AXIS_TEXT_SHARE) * ((dot(c.embedding, ctx.textVector) + 1) / 2);
    if (ctx.seedVector) mood = SEED_AXIS_SHARE * mood + (1 - SEED_AXIS_SHARE) * tasteSimilarity(dot(c.embedding, ctx.seedVector));
  } else if (topic != null) {
    mood = topic;
  } else if (ctx.moodVector) {
    mood = (dot(c.embedding, ctx.moodVector) + 1) / 2;
  }
  return {
    taste: round6(taste),
    mood: round6(clamp01(mood)),
    quality: round6(c.qualityPct ?? 0),
    popularity: round6(c.popPct ?? 0),
    novelty: round6(1 - (c.popPct ?? 1)),
  };
}

export interface Scored {
  candidate: Candidate;
  components: Components;
  /** The weighted sum before the "not this" penalty, in [0, 1]. */
  baseScore: number;
  score: number;
}

export function scoreCandidate(c: Candidate, ctx: ScoringContext): Scored {
  const comp = components(c, ctx);
  const w = ctx.weights;
  const baseScore = round6(w.taste * comp.taste + w.mood * comp.mood + w.quality * comp.quality + w.popularity * comp.popularity + w.novelty * comp.novelty);
  const score = round6(baseScore - (ctx.notThisIds.has(c.id) ? ctx.notThisPenalty : 0));
  return { candidate: c, components: comp, baseScore, score };
}
