import { describe, expect, it } from 'vitest';
import { coverOf, luminance, titleSize } from '../cover-art.ts';

/** Luminance of the cover type colours in tokens.css: --cover-ink and --cover-cream. */
const INK = 0.0108;
const CREAM = 0.8606;
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const GENRES = ['action', 'adventure', 'animation', 'biography', 'comedy', 'crime', 'documentary', 'drama', 'family', 'fantasy', 'history', 'horror', 'music', 'mystery', 'romance', 'science_fiction', 'sport', 'thriller', 'war', 'western', null];

describe('coverOf', () => {
  it('gives the same film the same cover every time', () => {
    const film = { id: 'Q42', primaryGenre: 'drama', look: { tone: 4, intensity: 3 } };
    expect(coverOf(film)).toEqual(coverOf({ ...film }));
  });

  it('gives different films of one genre different covers', () => {
    const covers = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'].map((id) => coverOf({ id, primaryGenre: 'drama', look: { tone: 4, intensity: 3 } }));
    expect(new Set(covers.map((c) => `${c.angle}-${c.motif}-${c.hue}`)).size).toBeGreaterThan(4);
  });

  it('sets light films on pale covers with ink type and dark films on deep covers with cream type', () => {
    expect(coverOf({ id: 'Q7', primaryGenre: 'comedy', look: { tone: 1, intensity: 2 } }).type).toBe('ink');
    expect(coverOf({ id: 'Q7', primaryGenre: 'comedy', look: { tone: 5, intensity: 2 } }).type).toBe('cream');
    expect(coverOf({ id: 'Q7', primaryGenre: 'comedy' }).type).toBe('cream');
  });

  it('keeps 4.5:1 between the type and both gradient stops for every genre, tone and intensity', () => {
    for (const primaryGenre of GENRES)
      for (let tone = 1; tone <= 5; tone++)
        for (let intensity = 1; intensity <= 5; intensity++)
          for (const id of ['Q1', 'Q99', 'Q12345', 'Q7777777']) {
            const c = coverOf({ id, primaryGenre, look: { tone, intensity } });
            const type = c.type === 'ink' ? INK : CREAM;
            expect(ratio(type, luminance(c.hue, c.saturation, c.light))).toBeGreaterThanOrEqual(4.5);
            expect(ratio(type, luminance(c.hue2, c.saturation, c.light2))).toBeGreaterThanOrEqual(4.5);
          }
  });
});

describe('coverOf without mood data', () => {
  it('is muted below every tagged cover and keeps its contrast', () => {
    const tagged = GENRES.flatMap((primaryGenre) => [1, 3, 5].map((tone) => coverOf({ id: 'Q5', primaryGenre, look: { tone, intensity: 1 } }).saturation));
    for (const primaryGenre of GENRES) {
      const c = coverOf({ id: 'Q1079', primaryGenre });
      expect(c.saturation).toBeLessThan(Math.min(...tagged));
      expect(ratio(CREAM, luminance(c.hue, c.saturation, c.light))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(CREAM, luminance(c.hue2, c.saturation, c.light2))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('titleSize', () => {
  it('sets longer titles smaller', () => {
    expect(titleSize('Heat')).toBe('xl');
    expect(titleSize('Breakfast at Tiffany’s')).toBe('m');
    expect(titleSize('Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb')).toBe('xs');
  });
});
