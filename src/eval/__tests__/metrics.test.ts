import { describe, expect, it } from 'vitest';
import { bootstrap, ndcgAtK, precisionAtK, recallAtK } from '../metrics.ts';

const rel = new Set(['a', 'c', 'x']);
const ranked = ['a', 'b', 'c', 'd'];

describe('ranking metrics', () => {
  it('match hand-computed values', () => {
    expect(precisionAtK(ranked, rel, 4)).toBe(0.5);
    expect(precisionAtK(ranked, rel, 2)).toBe(0.5);
    expect(recallAtK(ranked, rel, 4)).toBeCloseTo(2 / 3, 12);
    expect(recallAtK(ranked, new Set(), 4)).toBe(0);
    // DCG = 1/log2(2) + 1/log2(4) = 1.5; ideal for 3 relevant in 4 = 1 + 1/log2(3) + 1/2.
    expect(ndcgAtK(ranked, rel, 4)).toBeCloseTo(1.5 / (1 + 1 / Math.log2(3) + 0.5), 12);
    expect(ndcgAtK(['a', 'c', 'x'], rel, 3)).toBeCloseTo(1, 12);
    expect(ndcgAtK(['b'], rel, 1)).toBe(0);
  });

  it('bootstraps a reproducible interval around the mean', () => {
    const xs = [0, 1, 0, 1, 1, 0, 1, 1, 0, 1];
    const a = bootstrap(xs, { seed: 3 });
    expect(a).toEqual(bootstrap(xs, { seed: 3 }));
    expect(a.mean).toBeCloseTo(0.6, 12);
    expect(a.lo).toBeLessThanOrEqual(0.6);
    expect(a.hi).toBeGreaterThanOrEqual(0.6);
    expect(bootstrap([0.5, 0.5]).lo).toBe(0.5);
  });
});
