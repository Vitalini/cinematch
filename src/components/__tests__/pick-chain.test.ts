import { describe, expect, it } from 'vitest';
import { MAX_EXCLUDE as API_MAX_EXCLUDE } from '../../server/recommend-service.ts';
import { canAskMore, excludeFor, MAX_EXCLUDE, newChain, requestKey, withPage, withRejected, type Chain } from '../pick-chain.ts';

const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `Q${from + i}`);
/** A chain with `n` full pages shown: Q1-Q5, Q6-Q10 and so on. */
const shown = (n: number): Chain => Array.from({ length: n }, (_, p) => p).reduce((c, p) => withPage(c, p, ids(p * 5 + 1, p * 5 + 5)), newChain('k'));

describe('the Five more chain', () => {
  it('keys a request by its fields, not their order or the page', () => {
    expect(requestKey({ moodId: 'cozy', k: 5 })).toBe(requestKey({ k: 5, moodId: 'cozy' }));
    expect(requestKey({ moodId: 'cozy', k: 5, exclude: ['Q1'] })).toBe(requestKey({ moodId: 'cozy', k: 5 }));
    expect(requestKey({ moodId: 'cozy', k: 5 })).not.toBe(requestKey({ moodId: 'cozy', k: 5, company: 'kids' }));
    expect(requestKey({ moodId: 'cozy', k: 5 })).not.toBe(requestKey({ moodId: 'cozy', k: 5, maxRuntimeMin: 90 }));
  });

  it('asks for the next page without the five shown', () => {
    const chain = shown(1);
    expect(excludeFor(chain, 0)).toEqual([]);
    expect(excludeFor(chain, 1)).toEqual(ids(1, 5));
    expect(excludeFor(shown(2), 2)).toEqual(ids(1, 10));
  });

  it('keeps a film rejected with "Not this" out of the next page, and lets it back after Undo', () => {
    const rejected = withRejected(shown(1), { reject: 'Q3' });
    // The page asked again refills from films not shown before; Q3 stays out of it.
    expect(excludeFor(rejected, 0)).toEqual(['Q3']);
    const refilled = withPage(rejected, 0, ['Q1', 'Q2', 'Q4', 'Q5', 'Q6']);
    expect(excludeFor(refilled, 1)).toEqual([...ids(1, 6)]);
    const restored = withRejected(refilled, { restore: 'Q3' });
    expect(restored.rejected).toEqual([]);
    expect(excludeFor(restored, 0)).toEqual([]);
    // Q3 was shown on page 1, so page 2 still leaves it out.
    expect(excludeFor(restored, 1)).toContain('Q3');
  });

  it('remembers every film a page showed, so a refreshed page never comes back on the next', () => {
    const chain = withPage(shown(1), 0, ['Q1', 'Q2', 'Q4', 'Q5', 'Q9']);
    expect(chain.pages[0]).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q9']);
    expect(withPage(chain, 1, ids(10, 14)).pages).toHaveLength(2);
  });

  it('offers more only after a full page', () => {
    expect(canAskMore(shown(1), 5)).toBe(true);
    expect(canAskMore(shown(1), 4)).toBe(false);
    expect(canAskMore(shown(1), 0)).toBe(false);
  });

  it('stops at the API limit of 100 excluded films', () => {
    expect(MAX_EXCLUDE).toBe(API_MAX_EXCLUDE);
    expect(canAskMore(shown(20), 5)).toBe(true);
    expect(excludeFor(shown(20), 20)).toHaveLength(100);
    expect(canAskMore(shown(21), 5)).toBe(false);
    // A page asked again late in a long chain still sends no more than the API takes, the latest kept.
    const late = withRejected(shown(21), { reject: 'Q103' });
    expect(excludeFor(late, 20)).toHaveLength(MAX_EXCLUDE);
    expect(excludeFor(late, 20)).toContain('Q103');
    expect(excludeFor(late, 20)).not.toContain('Q1');
  });
});
