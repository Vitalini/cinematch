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
