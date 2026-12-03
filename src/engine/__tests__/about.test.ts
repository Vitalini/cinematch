import { describe, expect, it } from 'vitest';
import { activeNeverGenres, eraOf, implicitRequest, withinCeiling } from '../about.ts';
import { normaliseAxis } from '../moods.ts';
import type { Candidate, RecommendRequest, StatedTaste } from '../types.ts';

const NONE: StatedTaste = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
/** A film at an intensity level of 1-5, or without a mood row. */
const film = (genres: string[], level: number | null): Pick<Candidate, 'mood' | 'genres'> => ({
  genres,
  mood: level == null ? null : { axes: { tone: 0.5, pace: 0.5, intensity: normaliseAxis(level), complexity: 0.5 }, fits: {}, familyOk: false },
});
const request = (r: Partial<RecommendRequest>): RecommendRequest => ({ company: 'solo', ...r });

describe('eras', () => {
  it('puts each year in exactly one era, and an unknown year in none', () => {
    expect([1969, 1970, 1989, 1990, 2009, 2010, 2026].map(eraOf)).toEqual(['classics', '1970s_80s', '1970s_80s', '1990s_2000s', '1990s_2000s', '2010s_now', '2010s_now']);
    expect(eraOf(null)).toBeNull();
  });
});

describe('the intensity ceiling', () => {
  it('keeps levels 1-2 under Gentle and 1-4 under Some tension', () => {
    expect([2, 3].map((l) => withinCeiling(film(['drama'], l), 'gentle'))).toEqual([true, false]);
    expect([4, 5].map((l) => withinCeiling(film(['drama'], l), 'some_tension'))).toEqual([true, false]);
  });

  it('judges a film without a mood row by its genres', () => {
    expect(withinCeiling(film(['comedy'], null), 'gentle')).toBe(true);
    expect(withinCeiling(film(['comedy', 'crime'], null), 'gentle')).toBe(false);
    expect(withinCeiling(film(['drama'], null), 'gentle')).toBe(false);
    expect(withinCeiling(film(['drama'], null), 'some_tension')).toBe(true);
    expect(withinCeiling(film(['horror'], null), 'some_tension')).toBe(false);
  });
});

describe('implicit requests', () => {
  const v = new Float32Array([1, 0]);
  it('are a mood or feel words with no topic', () => {
    expect(implicitRequest(request({ moodId: 'cozy' }))).toBe(true);
    expect(implicitRequest(request({ queryVector: v, axisTarget: { pace: 0, tone: 1 } }))).toBe(true);
  });

  it('are not a seed, a genre list or text that names a topic', () => {
    expect(implicitRequest(request({ seed: { filmId: 'Q1', modifiers: [] } }))).toBe(false);
    expect(implicitRequest(request({ queryVector: v, genres: ['horror'] }))).toBe(false);
    expect(implicitRequest(request({ moodId: 'scary', queryVector: v, namesTopic: true }))).toBe(false);
  });
});

describe('never genres', () => {
  it('stay active unless the text names them, the genre filter holds them or the seed has them', () => {
    const stated = { ...NONE, neverGenres: ['horror', 'thriller', 'romance', 'comedy'] };
    const r = request({ namedGenres: ['horror'], genres: ['thriller'] });
    expect(activeNeverGenres(stated, r, ['romance', 'drama'])).toEqual(['comedy']);
    expect(activeNeverGenres(stated, request({}), [])).toEqual(stated.neverGenres);
  });
});
