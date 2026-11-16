import { describe, expect, it } from 'vitest';
import { pickBest, weightGrid, type Trial } from '../tune.ts';

const trial = (precision5: number, eligible = true, taste = 0.35): Trial => ({ weights: { taste, mood: 0.35, quality: 0.15, popularity: 0.1, novelty: 0.05, mmrLambda: 0.7 }, precision5, eligible });

describe('tuning', () => {
  it('enumerates only weight sets on the grid that sum to 1', () => {
    const grid = weightGrid(0.1);
    expect(grid).toHaveLength(1001);
    for (const w of grid) {
      expect(Object.values(w).reduce((s, x) => s + x, 0)).toBeCloseTo(1, 9);
      for (const x of Object.values(w)) expect(Math.round(x * 10) / 10).toBeCloseTo(x, 9);
    }
    expect(new Set(grid.map((w) => JSON.stringify(w))).size).toBe(grid.length);
  });

  it('keeps the defaults on a tie or a gain below the minimum', () => {
    const defaults = trial(0.5);
    expect(pickBest([trial(0.5, true, 0.4)], defaults)).toBe(defaults);
    expect(pickBest([trial(0.51, true, 0.4)], defaults)).toBe(defaults);
    const better = trial(0.53, true, 0.4);
    expect(pickBest([better], defaults)).toBe(better);
  });

  it('never picks a set that fails the gate or the owner checks', () => {
    const defaults = trial(0.5);
    expect(pickBest([trial(0.9, false, 0.4)], defaults)).toBe(defaults);
  });
});
