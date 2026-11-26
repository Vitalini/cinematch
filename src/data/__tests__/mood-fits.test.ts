import { describe, expect, it } from 'vitest';
import { continuousFits, GENRE_FIT_SHARE } from '../axes/mood-fits.ts';

const v = (...xs: number[]) => Float32Array.from(xs);

describe('continuous mood fits', () => {
  it('mixes the genre match with the embedding percentile', () => {
    const films = [
      { vector: v(1, 0), buckets: ['horror'] },
      { vector: v(1, 0), buckets: ['romance'] },
      { vector: v(0, 1), buckets: ['horror'] },
    ];
    const [a, b, c] = continuousFits(films, { scary: v(1, 0) });
    // Same vector, same percentile: only the genre bucket tells them apart.
    expect(a!.scary! - b!.scary!).toBeCloseTo(GENRE_FIT_SHARE, 2);
    // A horror film far from the centroid keeps at least the genre share.
    expect(c!.scary).toBeGreaterThanOrEqual(GENRE_FIT_SHARE);
    expect(Object.keys(a!)).toEqual(['scary']);
  });

  it('keeps every fit in [0, 1]', () => {
    const films = [0, 1, 2, 3].map((i) => ({ vector: v(Math.cos(i), Math.sin(i)), buckets: i % 2 ? ['comedy'] : [] }));
    for (const f of continuousFits(films, { funny: v(1, 0), cozy: v(0, 1) })) for (const x of Object.values(f)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    }
  });
});
