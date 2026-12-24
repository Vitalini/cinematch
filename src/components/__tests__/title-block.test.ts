import { describe, expect, it } from 'vitest';
import { feelLine, titleBlock } from '../title-block.ts';

describe('the colour block of a title', () => {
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
  ])('takes the family of %s: %s, deeper as the tone darkens', (genre, family) => {
    expect([0.2, 0.5, 0.8].map((tone) => titleBlock(genre, tone))).toEqual([`${family}-light`, `${family}-mid`, `${family}-deep`]);
  });

  it('is neutral with no mood tags, no genre or a genre with no family', () => {
    expect(titleBlock('drama', undefined)).toBe('neutral');
    expect(titleBlock(null, 0.2)).toBe('neutral');
    expect(titleBlock('sport', 0.2)).toBe('neutral');
  });
});

it('says the feel of a film in four words', () => {
  expect(feelLine({ tone: 0.2, pace: 0.5, intensity: 0.8, complexity: 0 })).toBe('Light · Steady · Intense · Easy to follow');
});
