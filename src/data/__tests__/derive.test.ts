import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../db/client.ts';
import { film, filmEmbedding, filmMood, moodCentroid } from '../../db/schema.ts';
import { EMBEDDING_DIM } from '../embed/model.ts';
import { isFresh, STEPS } from '../setup.ts';
import { bayesianQuality, derive, deriveSignals } from '../derive.ts';

const unit = (i: number) => {
  const v = new Array<number>(EMBEDDING_DIM).fill(0);
  v[i] = 1;
  return v;
};

describe('quality signals', () => {
  it('equals the prior with no critic scores and moves halfway with one', () => {
    expect(bayesianQuality(0.4, [])).toBe(0.4);
    expect(bayesianQuality(0.4, [0.9])).toBeCloseTo(0.65);
  });

  it('ranks notability and acclaim into percentiles', () => {
    const s = deriveSignals([
      { id: 'Q1', year: 1999, sitelinks: 10, awardWins: 0, awardNoms: 0, criticScores: [] },
      { id: 'Q2', year: 1999, sitelinks: 100, awardWins: 5, awardNoms: 10, criticScores: [] },
      { id: 'Q3', year: 1999, sitelinks: 50, awardWins: 0, awardNoms: 1, criticScores: [{ source: 'metacritic', value: 0.2 }] },
    ]);
    expect(s.map((x) => x.popPct)).toEqual([0, 1, 0.5]);
    expect(s[0]!.quality).toBe(0);
    expect(s[1]!.quality).toBe(1);
    expect(s[2]!.quality).toBeCloseTo((0.2 + 0.6 * 0.5 + 0.4 * 0.5) / 2);
    expect(s[1]!.qualityPct).toBe(1);
  });

  it('ranks quality inside the release band: the best film of each band gets the top percentile', () => {
    const at = (id: string, year: number | null, sitelinks: number) => ({ id, year, sitelinks, awardWins: 0, awardNoms: 0, criticScores: [] });
    const s = deriveSignals([at('Q1', 1950, 300), at('Q2', 1955, 200), at('Q3', 2015, 40), at('Q4', 2019, 20), at('Q5', 2012, 30), at('Q6', null, 10), at('Q7', 1985, 25)]);
    const pct = Object.fromEntries(s.map((x) => [x.id, x.qualityPct]));
    // Q3 is the best of 2010 on, though four films outside its band have more sitelinks.
    expect(pct).toEqual({ Q1: 1, Q2: 0, Q3: 1, Q4: 0, Q5: 0.5, Q6: 0.5, Q7: 0.5 });
    // Popularity stays a catalogue-wide percentile.
    expect(s.find((x) => x.id === 'Q3')!.popPct).toBe(4 / 6);
  });
});

describe('derive step', () => {
  let h: DbHandle;
  beforeEach(async () => {
    h = await openDb('memory:');
  });
  afterEach(async () => {
    await h.close();
  });

  it('stores signals and a unit centroid per mood from its best-fitting films', async () => {
    await h.db.insert(film).values([1, 2, 3].map((i) => ({ id: `Q${i}`, title: `F${i}`, sitelinks: i * 10, genreBuckets: i === 3 ? ['horror'] : [] })));
    await h.db.insert(filmEmbedding).values([1, 2, 3].map((i) => ({ filmId: `Q${i}`, model: 'stub', embedding: unit(i), textHash: 'h' })));
    await h.db.insert(filmMood).values(
      [1, 2, 3].map((i) => ({
        filmId: `Q${i}`,
        tone: 1,
        pace: 1,
        intensity: 1,
        complexity: 1,
        moods: i === 3 ? [{ id: 'scary', fit: 0.9 }] : [{ id: 'cozy', fit: 0.9 }],
        method: 'zero_shot' as const,
        methodVersion: 'zs-1',
      })),
    );
    expect(await derive(h.db)).toMatchObject({ films: 3, centroids: 2 });
    const rows = await h.db.select().from(moodCentroid);
    const cozy = rows.find((r) => r.moodId === 'cozy')!;
    expect(cozy.nFilms).toBe(2);
    expect(cozy.embedding[1]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(cozy.embedding[2]).toBeCloseTo(Math.SQRT1_2, 5);
    const films = await h.db.select({ id: film.id, popPct: film.popPct, quality: film.quality }).from(film);
    expect(films.find((f) => f.id === 'Q3')!.popPct).toBe(1);
    expect(films.every((f) => f.quality != null)).toBe(true);
    const fits = await h.db.select({ id: filmMood.filmId, fits: filmMood.moodFits }).from(filmMood);
    // One fit per mood with a centroid, for every film, including moods outside its stored top 3.
    for (const f of fits) expect(Object.keys(f.fits!).sort()).toEqual(['cozy', 'scary']);
    // Q3 is the closest to the scary centroid and a horror film: full fit.
    expect(fits.find((f) => f.id === 'Q3')!.fits).toEqual({ cozy: 0, scary: 1 });
  });
});

describe('setup step freshness', () => {
  const step = (name: string) => STEPS.find((s) => s.name === name)!;
  const row = (name: string, at: number, counts: Record<string, unknown> = {}) => ({ name, status: 'done' as const, cursor: null, counts, updatedAt: new Date(at) });

  it('reruns a data step whose input finished after it, and ingest on a new target', () => {
    expect(isFresh(step('embed'), row('embed', 20), [row('ingest', 5), row('text', 10)], 100)).toBe(true);
    expect(isFresh(step('embed'), row('embed', 20), [row('ingest', 5), row('text', 30)], 100)).toBe(false);
    expect(isFresh(step('ingest'), row('ingest', 5, { target: 300 }), [], 12000)).toBe(false);
    expect(isFresh(step('ingest'), row('ingest', 5, { target: 12000 }), [], 12000)).toBe(true);
    expect(isFresh(step('model:fetch'), row('model:fetch', 1), [row('ingest', 5)], 1)).toBe(true);
  });
});
