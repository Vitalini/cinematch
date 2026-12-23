import { describe, expect, it } from 'vitest';
import { freshMeasure, freshWindow, isFresh, keepsFreshPlace, qualifyingFresh } from '../fresh.ts';
import { scoringContext, type Scored } from '../score.ts';
import { DEFAULT_WEIGHTS } from '../weights.ts';
import { fixtureCandidates, fixtureFilms, input } from './fixture-source.ts';

const TODAY = '2026-12-22';

describe('the fresh window', () => {
  it('holds the 24 months before the request day, both ends included', () => {
    expect(isFresh('2025-01-22', TODAY), '23 months earlier').toBe(true);
    expect(isFresh('2024-11-22', TODAY), '25 months earlier').toBe(false);
    expect(isFresh('2024-12-22', TODAY), 'first day').toBe(true);
    expect(isFresh('2024-12-21', TODAY), 'a day before the first').toBe(false);
    expect(isFresh(TODAY, TODAY), 'today').toBe(true);
    expect(isFresh('2026-12-23', TODAY), 'tomorrow').toBe(false);
  });

  it('handles 29 February and month ends', () => {
    expect(freshWindow('2028-02-29')).toEqual({ from: '2026-02-28', to: '2028-02-29' });
    expect(isFresh('2024-02-29', '2026-02-28')).toBe(true);
    expect(isFresh('2024-02-29', '2026-03-01')).toBe(false);
    expect(isFresh('2024-10-31', '2026-10-31')).toBe(true);
    expect(isFresh('2024-10-30', '2026-10-31')).toBe(false);
  });

  it('never takes a date known only to the year, or no date', () => {
    expect(isFresh('2026-01-01', TODAY)).toBe(false);
    expect(isFresh('2026-01-02', TODAY)).toBe(true);
    expect(isFresh(null, TODAY)).toBe(false);
  });

  it('makes "Perfect Days" the one fresh fixture film on 2024-06-01', () => {
    expect(fixtureFilms.filter((f) => isFresh(f.release_date, '2024-06-01')).map((f) => f.title)).toEqual(['Perfect Days']);
  });
});

describe('the fit test of a fresh film', () => {
  const film = (i: number, mood: number, quality: number, score = 0.5): Scored => ({
    candidate: fixtureCandidates[i]!,
    components: { taste: 0, mood, quality, popularity: 0, novelty: 0 },
    baseScore: score,
    fitScore: score,
    score,
  });
  const fitting = [film(0, 0.9, 0.2), film(1, 0.7, 0.8), film(2, 0.8, 0.6)];

  it('takes a film at the median mood component of the set and refuses one just below, whatever the score', () => {
    const at = film(3, 0.8, 0.1, 0.4);
    const above = film(4, 0.85, 0.1, 0.6);
    const below = film(5, 0.799999, 1, 0.9);
    expect(qualifyingFresh([at, below, above], fitting, 'mood')).toEqual([above, at]);
  });

  it('takes the mean of the two middle films for a set of even size', () => {
    const [at, below] = [film(3, 0.75, 0), film(4, 0.749, 0)];
    expect(qualifyingFresh([at, below], [film(0, 0.25, 0), film(1, 0.5, 0), film(2, 1, 0), film(5, 1, 0)], 'mood')).toEqual([at]);
  });

  it('compares quality for a request with constraints only', () => {
    const measure = (request: Parameters<typeof input>[0]) => freshMeasure(scoringContext(input(request), DEFAULT_WEIGHTS));
    expect(measure({ maxRuntimeMin: 100 })).toBe('quality');
    expect(measure({ moodId: 'cozy' })).toBe('mood');
    expect(measure({ axisTarget: { tone: 0.2 } })).toBe('mood');
    const [good, weak] = [film(3, 0, 0.6), film(4, 1, 0.5)];
    expect(qualifyingFresh([good, weak], fitting, 'quality')).toEqual([good]);
  });

  it('takes no film without a well-fitting set', () => {
    expect(qualifyingFresh([film(3, 1, 1)], [], 'mood')).toEqual([]);
  });
});

describe('the requests that keep a place for a fresh film', () => {
  const stated = (eras: Array<'classics' | '2010s_now'>) => ({ stated: { watchWith: [], lovedGenres: [], neverGenres: [], eras, intensity: null } });

  it('keeps it for a mood or constraints, and for stated eras that hold the newest', () => {
    expect(keepsFreshPlace(input({ moodId: 'cozy' }))).toBe(true);
    expect(keepsFreshPlace(input({ maxRuntimeMin: 100 }))).toBe(true);
    expect(keepsFreshPlace(input({ moodId: 'cozy' }, stated(['classics', '2010s_now'])))).toBe(true);
  });

  it('keeps none for years, a release window, a seed, a person, a topic or stated eras without the newest', () => {
    expect(keepsFreshPlace(input({ moodId: 'cozy', years: { from: 1990, to: 1999 } }))).toBe(false);
    expect(keepsFreshPlace(input({ moodId: 'cozy', released: freshWindow('2026-12-23') }))).toBe(false);
    expect(keepsFreshPlace(input({ seed: { filmId: 'Q1', modifiers: [] } }))).toBe(false);
    expect(keepsFreshPlace(input({ onlyIds: ['Q1'] }))).toBe(false);
    expect(keepsFreshPlace(input({ moodId: 'cozy', namesTopic: true }))).toBe(false);
    expect(keepsFreshPlace(input({ moodId: 'cozy' }, stated(['classics'])))).toBe(false);
  });
});
