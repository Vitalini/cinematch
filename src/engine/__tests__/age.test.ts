import { describe, expect, it } from 'vitest';
import { ageFloor, minorRule } from '../age.ts';

const REF = 2026;
const rule = (birthYear: number) => minorRule({ birthYear, refYear: REF });

describe('age floor and the rules for minors', () => {
  it('takes the birthday as not yet come, and never goes below 0', () => {
    expect([2016, 2013, 2012, 2008, 2026, 1990].map((b) => ageFloor(b, REF))).toEqual([9, 12, 13, 17, 0, 35]);
  });

  it('gives the kids rule below 13, the teen rule at the age floor from 13 to 17, and no rule from 18 or with no year', () => {
    expect(rule(2016)).toEqual({ kids: true, teenAge: null });
    expect(rule(2013)).toEqual({ kids: true, teenAge: null });
    expect(rule(2026)).toEqual({ kids: true, teenAge: null });
    expect(rule(2012)).toEqual({ kids: false, teenAge: 13 });
    expect(rule(2008)).toEqual({ kids: false, teenAge: 17 });
    expect(rule(2007)).toEqual({ kids: false, teenAge: null });
    expect(rule(1990)).toEqual({ kids: false, teenAge: null });
    expect(minorRule(undefined)).toEqual({ kids: false, teenAge: null });
  });
});
