import { describe, expect, it } from 'vitest';
import { eraOf } from '../about.ts';
import { keepsGenres, roomFor, seedGenres } from '../mmr.ts';
import { createMemorySource } from '../memory-source.ts';
import { rank, recommend } from '../recommend.ts';
import type { Candidate, RecommendRequest } from '../types.ts';
import { DEFAULT_WEIGHTS } from '../weights.ts';
import { fixtureCentroids, fixtureTaggedCandidates, input } from './fixture-source.ts';

/** The rows g1, g2, g3, g5 and g6 of the registered scenarios: a seed prefers the films that keep half of its genres. */

const base = fixtureTaggedCandidates.find((c) => c.mood != null && !c.documentary)!;
/** Quantiles of the similarity to the seed: `NEAR` is in the closest hundredth, `CLOSER` in the closest tenth only. */
const scale = { p50: 0.1, p90: 0.7, p99: 0.9, p995: 0.95, p999: 0.99, max: 1 };
const [NEAR, CLOSER, FAR] = [0.92, 0.75, 0.3];
/** An embedding with this similarity to the seed. */
const at = (similarity: number) => {
  const v = new Float32Array(base.embedding.length);
  v[0] = similarity;
  v[1] = Math.sqrt(1 - similarity ** 2);
  return v;
};
let last = 0;
/** A film unlike any other to every cap. */
const film = (similarity: number, genres: string[], qualityPct = 0.5, over: Partial<Candidate> = {}): Candidate => {
  const n = ++last;
  return { ...base, id: `Q${n}`, embedding: at(similarity), genres, primaryGenre: `Q${n}`, qualityPct, popPct: 0.5, year: 1950 + ((n * 20) % 80), seriesQid: null, franchiseQid: null, ...over };
};
const several = (n: number, similarity: number, genres: string[], qualityPct = 0.5) => Array.from({ length: n }, (_, i) => film(similarity, genres, qualityPct - i / 1000));

const like = (genres: string[], films: readonly Candidate[], request: Partial<RecommendRequest> = {}) => {
  const seed = film(1, genres);
  const { items } = rank(films, input({ seed: { filmId: seed.id, modifiers: [] }, ...request }), undefined, { seed, scales: { seed: scale, liked: new Map() } });
  return items.map((i) => films.find((c) => c.id === i.filmId)!);
};
const ids = (films: readonly Candidate[]) => films.map((c) => c.id).sort();

describe('the genres of a seed', () => {
  it('g1: when five films that keep half of the genres fit under the caps, every pick keeps them', () => {
    const others = several(8, NEAR, ['war'], 1);
    for (const similarity of [NEAR, CLOSER, FAR]) {
      const keeping = several(5, similarity, ['comedy'], 0.1);
      expect(ids(like(['comedy', 'mystery'], [...others, ...keeping])), String(similarity)).toEqual(ids(keeping));
    }
  });

  it('g2: three such films stand first, and the closest others fill the list', () => {
    const near = several(2, NEAR, ['war'], 0.1);
    const keeping = [film(FAR, ['comedy'], 0.1), film(CLOSER, ['mystery'], 0.1), film(NEAR, ['comedy'], 0.1)];
    const list = like(['comedy', 'mystery'], [...several(4, CLOSER, ['war'], 1), ...near, ...keeping]);
    expect(ids(list.slice(0, 3))).toEqual(ids(keeping));
    expect(ids(list.slice(3))).toEqual(ids(near));
  });

  it('g2: such a film stands first too when only a cap that gives way lets it in', () => {
    const crime = { primaryGenre: 'crime' };
    const keeping = [0.5, 0.4, 0.3].map((q) => film(NEAR, ['comedy'], q, crime));
    const list = like(['comedy'], [...keeping, ...several(2, NEAR, ['war'], 1)]);
    expect(ids(list.slice(0, 3))).toEqual(ids(keeping));
  });

  it('g3: drama counts only when it is the only genre, and three of five genres are enough', () => {
    expect(seedGenres({ genres: ['drama'] })).toEqual(['drama']);
    const dramas = several(5, CLOSER, ['drama', 'war'], 0.1);
    const near = several(6, NEAR, ['comedy'], 1);
    expect(ids(like(['drama'], [...near, ...dramas]))).toEqual(ids(dramas));

    const five = ['comedy', 'mystery', 'crime', 'romance', 'war'];
    const three = several(5, CLOSER, five.slice(0, 3), 0.1);
    const two = several(6, NEAR, [...five.slice(0, 2), 'drama'], 1);
    expect(ids(like(five, [...two, ...three]))).toEqual(ids(three));
    expect(ids(like([...five, 'drama'], [...two, ...three]))).toEqual(ids(three));
  });

  it('g3: a seed with no genre has the list of its closest films', () => {
    const near = several(5, NEAR, ['comedy'], 0.1);
    expect(ids(like([], [...near, ...several(5, CLOSER, ['war'], 1)]))).toEqual(ids(near));
  });

  it('g5: takes no film from the closest tenth while five from the closest hundredth fit', () => {
    const near = several(5, NEAR, ['comedy'], 0.1);
    const outsider = film(CLOSER, ['comedy'], 1);
    const seed = film(1, ['comedy']);
    const scored = rank([...near, outsider], input({ seed: { filmId: seed.id, modifiers: [] }, k: 6 }), undefined, { seed, scales: { seed: scale, liked: new Map() } }).items;
    const score = (c: Candidate) => scored.find((i) => i.filmId === c.id)?.score ?? NaN;
    const five = like(['comedy'], [...near, outsider]);
    expect(ids(five)).toEqual(ids(near));
    const four = like(['comedy'], [...near.slice(0, 4), outsider]);
    expect(ids(four)).toEqual(ids([...near.slice(0, 4), outsider]));
    expect(score(outsider)).toBeGreaterThan(Math.max(...near.map(score)));
  });

  it('g6: a film with two of the four genres beside drama is in the first group', () => {
    const genres = ['drama', 'crime', 'mystery', 'thriller', 'romance'];
    expect(seedGenres({ genres })).toEqual(['crime', 'mystery', 'thriller', 'romance']);
    const half = film(CLOSER, ['crime', 'mystery'], 0.1);
    expect(keepsGenres({ genres })({ candidate: half })).toBe(true);
    expect(like(genres, [...several(6, NEAR, ['drama', 'crime'], 1), half])[0]).toBe(half);
  });

  it('g1: reads past the first 200 neighbours while the closest tenth can still fill the page', async () => {
    const seed = film(1, ['comedy']);
    const others = several(200, 0.8, ['war'], 1);
    const keeping = several(5, 0.75, ['comedy'], 0.1);
    const outside = several(5, 0.6, ['comedy'], 1);
    const of = async (films: readonly Candidate[]) => {
      const memory = createMemorySource([seed, ...films], fixtureCentroids);
      const reads: number[] = [];
      const source = { ...memory, similarityScales: async () => [scale], candidates: (q: Parameters<typeof memory.candidates>[0]) => (reads.push(q.limit), memory.candidates(q)) };
      const { items } = await recommend(input({ seed: { filmId: seed.id, modifiers: [] } }), { source });
      return { list: items.map((i) => i.filmId), reads };
    };
    const { list, reads } = await of([...others, ...keeping, ...outside]);
    expect(list.sort()).toEqual(ids(keeping));
    expect(reads).toEqual([200, 800]);
    // A film outside the closest tenth is not read for its genre, and a page that is full reads once.
    expect((await of([...others, ...outside])).list.some((id) => outside.some((c) => c.id === id))).toBe(false);
    expect((await of([...several(5, NEAR, ['comedy']), ...others])).reads).toEqual([200]);
  });

  it('counts the room under the caps without a search through every group of films', () => {
    const films = Array.from({ length: 200 }, (_, n) => film(NEAR, ['crime'], 0.5, { primaryGenre: n % 2 ? 'crime' : 'thriller', seriesQid: `Q${900_000 + (n >> 2)}`, year: 1950 + ((n * 7) % 80) }));
    const started = performance.now();
    expect(like(['crime'], films)).toHaveLength(5);
    const caps = { ...DEFAULT_WEIGHTS, seedSeries: null };
    expect(roomFor([], films.map((candidate) => ({ candidate })), 5, caps)).toBe(4);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('gives every place to such films in 200 invented sets where a full search finds five', () => {
    let state = 7;
    const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const choose = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
    const most = (list: readonly Candidate[], key: (c: Candidate) => string | null) => Math.max(0, ...list.map((c) => (key(c) ? list.filter((o) => key(o) === key(c)).length : 0)));
    const fits = (list: readonly Candidate[]) => most(list, (c) => c.primaryGenre) <= 2 && most(list, (c) => c.seriesQid) <= 2 && most(list, (c) => eraOf(c.year)) <= 2;
    const reaches = (list: readonly Candidate[], rest: readonly Candidate[]): boolean => list.length === 5 || rest.some((c, i) => fits([...list, c]) && reaches([...list, c], rest.slice(i + 1)));
    let full = 0;
    for (let n = 0; n < 200; n++) {
      const films = Array.from({ length: 14 + Math.floor(next() * 8) }, () =>
        film(choose([NEAR, CLOSER, FAR]), [choose(['comedy', 'war'])], next(), { primaryGenre: choose(['a', 'b', 'c', 'd']), seriesQid: next() < 0.4 ? choose(['Q9001', 'Q9002']) : null, year: choose([1950, 1975, 1995, 2015]) }),
      );
      const list = like(['comedy'], films);
      const keeps = list.map((c) => c.genres.includes('comedy'));
      expect(list).toHaveLength(5);
      expect(keeps, String(n)).toEqual([...keeps].sort((a, b) => Number(b) - Number(a)));
      if (!reaches([], films.filter((c) => c.genres.includes('comedy')))) continue;
      full++;
      expect(keeps.every(Boolean), String(n)).toBe(true);
    }
    expect(full).toBeGreaterThan(50);
    expect(full).toBeLessThan(200);
  });
});
