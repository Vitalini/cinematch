import { describe, expect, it } from 'vitest';
import { freshWindow, isFresh } from '../fresh.ts';
import { fixtureFilms } from './fixture-source.ts';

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
