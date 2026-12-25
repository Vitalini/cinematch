import { clamp01 } from './scale.ts';
import type { Axes, Candidate, Filters, Viewer } from './types.ts';
import type { Weights } from './weights.ts';

/** A viewer under this age gets the kids rule. */
export const TEEN_AGE = 13;
/** A viewer under this age gets the teen rule. */
export const ADULT_AGE = 18;

/**
 * The age a viewer has at least reached in `refYear`: the birthday is taken as not yet come, so a
 * minor is never treated as older than they are.
 */
export function ageFloor(birthYear: number, refYear: number): number {
  return Math.max(0, refYear - birthYear - 1);
}

/** The suitability part of the hard filters: the With-kids rule, the child rule or the teen rule at an age floor, or none. */
export type Suitability = Pick<Filters, 'kids' | 'childAge' | 'teenAge' | 'untaggedBefore'>;
export const NO_RULE: Suitability = Object.freeze({ kids: false, childAge: null, teenAge: null });

/** The rule a viewer's age floor sets: the child rule under 13, teen from 13 to 17, none for an adult or an unknown year. */
export function minorRule(viewer: Viewer | undefined): Suitability {
  if (!viewer) return NO_RULE;
  const age = ageFloor(viewer.birthYear, viewer.refYear);
  return age < TEEN_AGE ? { kids: false, childAge: age, teenAge: null } : age < ADULT_AGE ? { kids: false, childAge: null, teenAge: age } : NO_RULE;
}

/** True when a rule keeps to films for children: the With-kids rule or the child rule. */
export const childrenRule = (rule: Pick<Suitability, 'kids' | 'childAge'>) => rule.kids || rule.childAge != null;
/** True when any suitability rule applies: With kids, or a viewer under 18. */
export const anyRule = (rule: Suitability) => childrenRule(rule) || rule.teenAge != null;

/** The ages whose films shape a viewer's taste: a film released then gets the full era boost. */
export const FORMATIVE_AGES = { from: 8, to: 30 } as const;
/** A film released more than this many years before the viewer's birth starts to lose score... */
export const OLDER_BY_YEARS = 10;
/** ...and reaches the full penalty this many years further back. */
export const PENALTY_SPAN_YEARS = 30;
/** The penalty strength falls from 1 at 18 to this floor at 60. */
const STRENGTH_FLOOR = 0.25;
const STRENGTH_FADE_YEARS = 42;

/** How strongly much older films lose score: 1 for a minor, falling from 18 to 0.25 at 60 and after. */
export function eraStrength(age: number): number {
  return age < ADULT_AGE ? 1 : 1 - (1 - STRENGTH_FLOOR) * clamp01((age - ADULT_AGE) / STRENGTH_FADE_YEARS);
}

/**
 * How a film's release year sits with a viewer: +1 in their formative years, a penalty growing to
 * `-eraStrength` for films much older than the viewer, else 0 (also for an unknown year).
 */
export function eraAffinity(year: number | null, birthYear: number, age: number): number {
  if (year == null) return 0;
  if (year >= birthYear + FORMATIVE_AGES.from && year <= birthYear + FORMATIVE_AGES.to) return 1;
  if (year < birthYear - OLDER_BY_YEARS) return -eraStrength(age) * clamp01((birthYear - OLDER_BY_YEARS - year) / PENALTY_SPAN_YEARS);
  return 0;
}

/** The share of a prior left after `ratedCount` films shape the taste: 1 with none, 0.5 at `half`. */
export const priorShrink = (ratedCount: number, half: number) => half / (Math.max(0, ratedCount) + half);

/** A child's lean toward simpler and livelier films, on normalised axes, from -0.5 to 0.5. */
export const kidsMoodPrior = (axes: Axes) => (1 - axes.complexity + axes.pace) / 2 - 0.5;

/**
 * Genre buckets that lean toward a family audience ("family" holds children's films, "music"
 * holds musicals). The mood axes cannot tell a slow drama for adults from a gentle family film
 * (both read as light and calm), so the genre decides.
 */
export const FAMILY_GENRES: readonly string[] = ['family', 'animation', 'comedy', 'adventure', 'fantasy', 'music'];
export const familyLeaning = (c: Pick<Candidate, 'genres'>) => c.genres.some((g) => FAMILY_GENRES.includes(g));

/** The age priors of one request: the viewer's era and, under 13, the mood-axis lean and the family lean. */
export interface AgePrior {
  birthYear: number;
  age: number;
  /** `ageEra × shrink`. */
  eraWeight: number;
  /** `kidsMood × shrink` below 13; null from 13. */
  kidsWeight: number | null;
  /** `kidsFamily` below 13, not shrunk; null from 13. */
  familyWeight: number | null;
}

export function agePrior(viewer: Viewer, ratedCount: number, weights: Pick<Weights, 'ageEra' | 'kidsMood' | 'kidsFamily' | 'ageHalfRatings'>): AgePrior {
  const age = ageFloor(viewer.birthYear, viewer.refYear);
  const shrink = priorShrink(ratedCount, weights.ageHalfRatings);
  const child = age < TEEN_AGE;
  return { birthYear: viewer.birthYear, age, eraWeight: weights.ageEra * shrink, kidsWeight: child ? weights.kidsMood * shrink : null, familyWeight: child ? weights.kidsFamily : null };
}
