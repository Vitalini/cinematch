import { eraOf, implicitRequest, statedPrior, type StatedPrior } from './about.ts';
import { agePrior, eraAffinity, familyLeaning, kidsMoodPrior, type AgePrior } from './age.ts';
import { MOOD_IDS, MOODS, normalisePoint, targetAxes } from './moods.ts';
import { clamp01, relativeSimilarity, type Scales, type SimilarityScale } from './scale.ts';
import { FAMILY_REQUIRED_BELOW, familyFilm, tagged } from './filters.ts';
import type { Axes, Candidate, Components, MoodId, RecommendInput, SeedModifier, WatchWith } from './types.ts';
import { dot } from './vector.ts';
import { effectiveWeights, requestFocus, tasteAlpha, type Focus, type Weights } from './weights.ts';

/** Axis shift per seed modifier, on top of the hard bounds in `requestAxisBounds`. `shorter` and `newer` change only the filters. */
const MODIFIER_SHIFT: Record<SeedModifier, Partial<Axes>> = {
  lighter: { tone: -0.25, intensity: -0.25 },
  darker: { tone: 0.25 },
  faster: { pace: 0.25 },
  shorter: {},
  newer: {},
};

/** Scores and components are compared at this precision so float noise never reorders films. */
export const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

export function moodTarget(moodId: MoodId): Axes {
  const mood = MOODS.find((m) => m.id === moodId);
  if (!mood) throw new Error(`Unknown mood: ${moodId}`);
  return normalisePoint(mood.target);
}

/** `1 - (mean absolute difference over the target's axes)`, in [0, 1]. With all four axes it is `1 - sum / 4`. */
export function axisMatch(a: Axes, b: Partial<Axes>): number {
  const keys = targetAxes(b);
  return keys.length ? 1 - keys.reduce((s, k) => s + Math.abs(a[k] - b[k]!), 0) / keys.length : 0;
}

/** Share of the text similarity in the mood component when the text names a genre or topic. */
export const TOPIC_SHARE = 0.5;

/** Share of the axis match when free text maps onto the axes; the rest is the text similarity. */
export const AXIS_TEXT_SHARE = 0.85;

/**
 * Share of the axis match in the mood component of a named mood; the rest is the film's mood
 * fit. Axes alone cannot tell a horror film from a war film (both dark and intense), so the
 * fit, which measures what the film is about, carries half.
 */
export const MOOD_AXIS_SHARE = 0.5;

/**
 * Share of the axis match for a "like X" request; the rest is the film's similarity to the seed.
 * Similarity to the seed leads: axes alone match a space horror to any dark, intense film.
 * Modifiers act through hard bounds and the seed's neighbourhood, not through this share.
 */
export const SEED_AXIS_SHARE = 0.2;

/**
 * The axis share for a seed with tags, whose axes are read from the film itself. Measured on the
 * 20 seeds of `eval:seeds`: 0.35 and 0.4 tie, above 0.2.
 */
export const TAGGED_SEED_AXIS_SHARE = 0.35;
/** For a family seed, a film whose audience age is more than this many years above the seed's... */
export const AUDIENCE_GAP_YEARS = 4;
/** ...loses this much score. */
export const AUDIENCE_PENALTY = 0.1;
/** How many of a film's best-fitting moods the seed and a candidate compare. */
export const SHARED_MOODS_TOP = 3;

/** The youngest age a film suits: the higher of its tag age and its rating age. */
export const audienceAge = (c: Pick<Candidate, 'minAge' | 'mood'>) => Math.max(c.mood?.ageMin ?? 0, c.minAge ?? 0);

/** True for a "like X" request whose seed has tags: the seed rules apply (axis share, audience, shared mood, series). */
export const seedRules = (input: RecommendInput, seed: Candidate | null | undefined): seed is Candidate =>
  input.request.seed != null && seed != null && tagged(seed);

/** A film's best-fitting moods, at most `SHARED_MOODS_TOP`, ties in mood order; a mood it does not fit at all is left out. */
export function topMoods(c: Pick<Candidate, 'mood'>): MoodId[] {
  const fits = c.mood?.fits ?? {};
  return MOOD_IDS.filter((m) => (fits[m] ?? 0) > 0)
    .sort((a, b) => fits[b]! - fits[a]!)
    .slice(0, SHARED_MOODS_TOP);
}

/** Mood component against an axis target: axis match, mixed with the mood fit when a mood is named. */
export function targetMatch(mood: NonNullable<Candidate['mood']>, target: Partial<Axes>, moodId: MoodId | null): number {
  const match = axisMatch(mood.axes, target);
  return moodId ? MOOD_AXIS_SHARE * match + (1 - MOOD_AXIS_SHARE) * (mood.fits[moodId] ?? 0) : match;
}

/** The axis target of a request: the seed's axes shifted by its modifiers, else the mood's target with any axes the text names, else the text's axes. */
export function requestTarget(input: RecommendInput, seed?: Candidate | null): Partial<Axes> | null {
  const { request } = input;
  if (request.seed && seed?.mood) {
    const t = { ...seed.mood.axes };
    for (const m of request.seed.modifiers) for (const [k, d] of Object.entries(MODIFIER_SHIFT[m])) t[k as keyof Axes] = clamp01(t[k as keyof Axes] + d);
    return t;
  }
  const named = request.axisTarget && targetAxes(request.axisTarget).length ? request.axisTarget : null;
  // Axes the text names override the mood's target on those axes ("a sad film that makes me think").
  if (request.moodId) return { ...moodTarget(request.moodId), ...named };
  return named;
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
  /** Share of the axis match next to the seed similarity: `TAGGED_SEED_AXIS_SHARE` under the seed rules, else `SEED_AXIS_SHARE`. */
  seedAxisShare: number;
  /** The audience age of a family seed under the seed rules; null otherwise, so the score stays as it was. */
  seedAudience: number | null;
  focus: Focus;
  weights: Components;
  notThisIds: ReadonlySet<string>;
  notThisPenalty: number;
  /** Catalog scales of the taste, query and seed vectors. */
  scales: Scales;
  /** The scale of `moodVector`. */
  moodScale: SimilarityScale | undefined;
  /** The age priors of a mood request that names no topic, with a viewer; null otherwise, so the score stays as it was. */
  age: AgePrior | null;
  /** The stated priors of a request that names no topic, from the "About you" answers; null otherwise, so the score stays as it was. */
  stated: StatedPrior | null;
}

/** Without a scale a cosine maps linearly from -1 to 1 onto [0, 1]. */
const UNSCALED: SimilarityScale = { p50: -1, p90: 0.8, p99: 0.98, p995: 0.99, p999: 1, max: 1 };
const sim = (c: Candidate, v: Float32Array, s: SimilarityScale | undefined) => relativeSimilarity(dot(c.embedding, v), s ?? UNSCALED);

export function scoringContext(input: RecommendInput, weights: Weights, seed?: Candidate | null, scales: Scales = {}): ScoringContext {
  const { request, profile } = input;
  const target = requestTarget(input, seed);
  const moodVector = target ? null : (request.queryVector ?? (request.seed ? (seed?.embedding ?? null) : null));
  const hasMood = target != null || moodVector != null;
  const topicVector = request.genres?.length && !request.seed ? (request.queryVector ?? null) : null;
  const textVector = target && !request.moodId && !request.seed && !topicVector ? (request.queryVector ?? null) : null;
  const focus = requestFocus(request);
  const rules = seedRules(input, seed);
  return {
    taste: profile.taste,
    moodId: request.moodId ?? null,
    target,
    moodVector,
    textVector,
    topicVector,
    seedVector: target && request.seed ? (seed?.embedding ?? null) : null,
    seedAxisShare: rules ? TAGGED_SEED_AXIS_SHARE : SEED_AXIS_SHARE,
    seedAudience: rules && seed.mood?.family ? audienceAge(seed) : null,
    focus,
    weights: effectiveWeights(weights, tasteAlpha(weights, profile.ratedCount, profile.taste != null), hasMood, request.lesserKnown === true, focus),
    notThisIds: profile.notThisIds,
    notThisPenalty: weights.notThisPenalty,
    scales,
    moodScale: request.queryVector ? scales.query : scales.seed,
    // Stated eras replace the era the year of birth implies; the child's terms stay.
    age: profile.viewer && implicitRequest(request) ? agePrior(profile.viewer, profile.ratedCount, profile.stated?.eras.length ? { ...weights, ageEra: 0 } : weights) : null,
    stated: profile.stated ? statedPrior(profile.stated, request, profile.ratedCount, weights) : null,
  };
}

/** The four score components of a film, each in [0, 1]. */
function components(c: Candidate, ctx: ScoringContext): Components {
  const { scales } = ctx;
  const taste = ctx.taste ? sim(c, ctx.taste, scales.taste) : 0.5;
  let mood = 0.5;
  const topic = ctx.topicVector ? sim(c, ctx.topicVector, scales.query) : null;
  if (ctx.target && c.mood) {
    mood = targetMatch(c.mood, ctx.target, ctx.moodId);
    if (topic != null) mood = (1 - TOPIC_SHARE) * mood + TOPIC_SHARE * topic;
    if (ctx.textVector) mood = AXIS_TEXT_SHARE * mood + (1 - AXIS_TEXT_SHARE) * sim(c, ctx.textVector, scales.query);
    if (ctx.seedVector) mood = ctx.seedAxisShare * mood + (1 - ctx.seedAxisShare) * sim(c, ctx.seedVector, scales.seed);
  } else if (topic != null) {
    mood = topic;
  } else if (ctx.moodVector) {
    mood = sim(c, ctx.moodVector, ctx.moodScale);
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
  /** The weighted sum without the taste term, rescaled to [0, 1]: how well the film fits the request alone. */
  fitScore: number;
  score: number;
}

/**
 * The age terms of a film: the era term, and under 13 the kids-mood term (0 without a mood row)
 * and the family term (minus `kidsFamily` without a family-leaning genre, else 0; from 10 a tagged
 * film is read by its family flag instead of its genres).
 */
function ageTerms(c: Candidate, age: AgePrior): Pick<Components, 'era' | 'kidsMood' | 'kidsFamily'> {
  const era = age.eraWeight ? age.eraWeight * eraAffinity(c.year, age.birthYear, age.age) : 0;
  if (age.kidsWeight == null || age.familyWeight == null) return { era };
  const leans = age.age >= FAMILY_REQUIRED_BELOW && c.mood?.family != null ? c.mood.family : familyLeaning(c);
  return { era, kidsMood: c.mood ? age.kidsWeight * kidsMoodPrior(c.mood.axes) : 0, kidsFamily: leans ? 0 : -age.familyWeight };
}

/**
 * The lean of a film toward the people the viewer watches with, from -0.5 to 0.5, as the mean
 * over the answers: lighter films for a partner, livelier ones for friends, none for alone or for
 * kids, who have their own term (`withKids`). A film without a mood row gets no tone or pace lean.
 */
export function companyLean(c: Pick<Candidate, 'mood'>, watchWith: readonly WatchWith[]): number {
  const lean = (w: WatchWith) => {
    if (!c.mood || w === 'alone' || w === 'kids') return 0;
    return w === 'partner' ? 0.5 - c.mood.axes.tone : c.mood.axes.pace - 0.5;
  };
  return watchWith.length ? watchWith.reduce((s, w) => s + lean(w), 0) / watchWith.length : 0;
}

/** The stated terms of a film: the loved-genre term, the liked-era term (0 for an unknown year), the company lean and the kids lean. */
function statedTerms(c: Candidate, prior: StatedPrior): Pick<Components, 'statedGenre' | 'statedEra' | 'company' | 'withKids'> {
  const terms: Pick<Components, 'statedGenre' | 'statedEra' | 'company' | 'withKids'> = {};
  if (prior.lovedGenres.length) terms.statedGenre = c.genres.some((g) => prior.lovedGenres.includes(g)) ? prior.genreWeight : 0;
  if (prior.eras.length) {
    const era = eraOf(c.year);
    terms.statedEra = era && prior.eras.includes(era) ? prior.eraWeight : 0;
  }
  if (prior.watchWith.length) terms.company = prior.companyWeight * companyLean(c, prior.watchWith);
  if (prior.kidsWeight) terms.withKids = familyFilm(c) ? prior.kidsWeight : 0;
  return terms;
}

/**
 * The age, stated and audience terms add to `score` only: `baseScore` and `fitScore`, and with them
 * the set of films that fit a bare mood well, stay as they are, so the requested mood always wins.
 */
export function scoreCandidate(c: Candidate, ctx: ScoringContext): Scored {
  const comp = components(c, ctx);
  const w = ctx.weights;
  const baseScore = round6(w.taste * comp.taste + w.mood * comp.mood + w.quality * comp.quality + w.popularity * comp.popularity + w.novelty * comp.novelty);
  const fitScore = w.taste < 1 ? round6((baseScore - w.taste * comp.taste) / (1 - w.taste)) : 0;
  const penalised = baseScore - (ctx.notThisIds.has(c.id) ? ctx.notThisPenalty : 0);
  if (!ctx.age && !ctx.stated && ctx.seedAudience == null) return { candidate: c, components: comp, baseScore, fitScore, score: round6(penalised) };
  const terms = {
    ...(ctx.age && ageTerms(c, ctx.age)),
    ...(ctx.stated && statedTerms(c, ctx.stated)),
    ...(ctx.seedAudience != null && { audience: audienceAge(c) > ctx.seedAudience + AUDIENCE_GAP_YEARS ? -AUDIENCE_PENALTY : 0 }),
  };
  const shown = Object.fromEntries(Object.entries(terms).map(([k, v]) => [k, round6(v)]));
  const added = Object.values(terms).reduce((s, v) => s + v, 0);
  return { candidate: c, components: { ...comp, ...shown }, baseScore, fitScore, score: round6(penalised + added) };
}
