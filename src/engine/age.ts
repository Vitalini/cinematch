import type { Filters, Viewer } from './types.ts';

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

/** The suitability part of the hard filters: the kids rule, the teen rule at an age floor, or neither. */
export type Suitability = Pick<Filters, 'kids' | 'teenAge'>;
export const NO_RULE: Suitability = Object.freeze({ kids: false, teenAge: null });

/** The rule a viewer's age floor sets: kids under 13, teen from 13 to 17, none for an adult or an unknown year. */
export function minorRule(viewer: Viewer | undefined): Suitability {
  if (!viewer) return NO_RULE;
  const age = ageFloor(viewer.birthYear, viewer.refYear);
  return age < TEEN_AGE ? { kids: true, teenAge: null } : age < ADULT_AGE ? { kids: false, teenAge: age } : NO_RULE;
}
