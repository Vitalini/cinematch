import { describe, expect, it } from 'vitest';
import { colourFamily, depthOf } from '../title-block.ts';

describe('the colours of a film', () => {
  it.each([
    ['comedy', 'warm'],
    ['animation', 'warm'],
    ['drama', 'rose'],
    ['music', 'rose'],
    ['thriller', 'blue'],
    ['mystery', 'blue'],
    ['science_fiction', 'violet'],
    ['fantasy', 'violet'],
    ['documentary', 'green'],
    ['western', 'green'],
  ])('take the family of %s: %s', (genre, family) => {
    expect(colourFamily(genre)).toBe(family);
  });

  it('have no family with no genre or a genre outside the families', () => {
    for (const genre of [null, undefined, 'sport', 'constructor']) expect(colourFamily(genre)).toBeNull();
  });

  it('deepen as the tone darkens', () => {
    expect([0.2, 0.5, 0.8].map(depthOf)).toEqual(['light', 'mid', 'deep']);
  });
});
