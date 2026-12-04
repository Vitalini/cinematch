import { describe, expect, it } from 'vitest';
import { ageFloor, eraAffinity, eraStrength, familyLeaning, kidsMoodPrior, minorRule, priorShrink } from '../age.ts';

const REF = 2026;
const rule = (birthYear: number) => minorRule({ birthYear, refYear: REF });

describe('age floor and the rules for minors', () => {
  it('takes the birthday as not yet come, and never goes below 0', () => {
    expect([2016, 2013, 2012, 2008, 2026, 1990].map((b) => ageFloor(b, REF))).toEqual([9, 12, 13, 17, 0, 35]);
  });

  it('gives the kids rule below 13, the teen rule at the age floor from 13 to 17, and no rule from 18 or with no year', () => {
    expect(rule(2016)).toEqual({ kids: false, childAge: 9, teenAge: null });
    expect(rule(2013)).toEqual({ kids: false, childAge: 12, teenAge: null });
    expect(rule(2026)).toEqual({ kids: false, childAge: 0, teenAge: null });
    expect(rule(2012)).toEqual({ kids: false, childAge: null, teenAge: 13 });
    expect(rule(2008)).toEqual({ kids: false, childAge: null, teenAge: 17 });
    expect(rule(2007)).toEqual({ kids: false, childAge: null, teenAge: null });
    expect(rule(1990)).toEqual({ kids: false, childAge: null, teenAge: null });
    expect(minorRule(undefined)).toEqual({ kids: false, childAge: null, teenAge: null });
  });

  it('scores the era +1 in the formative years, 0 just outside them, and down to -s for much older films', () => {
    const b = 1990;
    const age = ageFloor(b, REF);
    expect(eraAffinity(b + 8, b, age)).toBe(1);
    expect(eraAffinity(b + 30, b, age)).toBe(1);
    expect(eraAffinity(b + 7, b, age)).toBe(0);
    expect(eraAffinity(b + 31, b, age)).toBe(0);
    expect(eraAffinity(b - 10, b, age)).toBe(0);
    expect(eraAffinity(b - 25, b, age)).toBeCloseTo(-eraStrength(age) / 2, 12);
    expect(eraAffinity(b - 40, b, age)).toBe(-eraStrength(age));
    expect(eraAffinity(b - 70, b, age)).toBe(-eraStrength(age));
    expect(eraAffinity(null, b, age)).toBe(0);
  });

  it('keeps the penalty strength at 1 for minors and at 18, and lets it fall to 0.25 at 60 and after', () => {
    expect([9, 17, 18].map(eraStrength)).toEqual([1, 1, 1]);
    expect(eraStrength(39)).toBeCloseTo(0.625, 12);
    expect(eraStrength(60)).toBe(0.25);
    expect(eraStrength(80)).toBe(0.25);
  });

  it('shrinks the priors as rated films grow: 1 with none, 0.5 at ten', () => {
    expect(priorShrink(0, 10)).toBe(1);
    expect(priorShrink(10, 10)).toBe(0.5);
    expect(priorShrink(30, 10)).toBe(0.25);
  });

  it('leans a child toward simpler, livelier films: from -0.5 to +0.5 around a neutral 0', () => {
    expect(kidsMoodPrior({ tone: 0.5, pace: 1, intensity: 0.5, complexity: 0 })).toBe(0.5);
    expect(kidsMoodPrior({ tone: 0.5, pace: 0, intensity: 0.5, complexity: 1 })).toBe(-0.5);
    expect(kidsMoodPrior({ tone: 0.5, pace: 0.5, intensity: 0.5, complexity: 0.5 })).toBe(0);
  });

  it('counts a film as family-leaning by its genres, not by its mood axes', () => {
    for (const g of ['family', 'animation', 'comedy', 'adventure', 'fantasy', 'music']) expect(familyLeaning({ genres: ['drama', g] })).toBe(true);
    expect(familyLeaning({ genres: ['drama', 'romance'] })).toBe(false);
    expect(familyLeaning({ genres: [] })).toBe(false);
  });
});
