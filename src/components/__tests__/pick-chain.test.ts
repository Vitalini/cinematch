import { describe, expect, it } from 'vitest';
import { MAX_EXCLUDE as API_MAX_EXCLUDE } from '../../server/recommend-service.ts';
import { canAskMore, capExclude, excludeFor, heldLines, MAX_EXCLUDE, newChain, replacementOf, requestKey, requestOfCard, restoredItems, retryChain, withPage, withRejected, type Chain } from '../pick-chain.ts';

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

  it('tries a failed page again with the changes made since', () => {
    const failed = shown(1);
    const now = withPage(withRejected(failed, { reject: 'Q1' }), 0, ['Q9']);
    expect(excludeFor(retryChain(failed, now, 1), 1)).toEqual([...ids(1, 5), 'Q9']);
    // The first page starts over, without the rejected film.
    expect(retryChain(newChain('k'), now, 0)).toEqual(newChain('k', ['Q1']));
    // The cards on screen answer another request: the failed one goes as it was.
    expect(retryChain(newChain('other'), now, 0)).toEqual(newChain('other'));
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

describe('a card replaced in place', () => {
  const answer = (...filmIds: string[]) => filmIds.map((id) => ({ film: { id } }));
  const page = ids(1, 5);

  it('takes the first film of the fresh answer that is not on the page', () => {
    expect(replacementOf(answer('Q1', 'Q3', 'Q7', 'Q4', 'Q8'), page)?.film.id).toBe('Q7');
  });

  it('finds none in an empty answer or in one that holds only films on the page', () => {
    expect(replacementOf([], page)).toBeNull();
    expect(replacementOf(answer('Q4', 'Q1', 'Q2'), page)).toBeNull();
  });

  it('asks the second time without the films on the page, under the API limit, chain ids first', () => {
    const chain = withRejected(shown(20), { reject: 'Q3' });
    const first = excludeFor(chain, 19);
    const second = capExclude([...first, ...ids(96, 100)]);
    expect(second).toEqual([...first, ...ids(96, 100)]);
    expect(second).toHaveLength(MAX_EXCLUDE);
    // Past the limit the page ids stay and the oldest chain ids give way.
    const long = shown(21);
    const capped = capExclude([...excludeFor(long, 20), ...ids(101, 105)]);
    expect(capped).toHaveLength(MAX_EXCLUDE);
    expect(capped.slice(-5)).toEqual(ids(101, 105));
    expect(capped).not.toContain('Q1');
  });

  it('puts an undone film back in its slot, never as a sixth card or twice', () => {
    const card = (id: string) => ({ film: { id } });
    const five = ['Q1', 'Q9', 'Q3', 'Q4', 'Q5'].map(card);
    const back = { old: card('Q2'), slot: 1, next: card('Q9') };
    expect(restoredItems(five, back)?.map((i) => i.film.id)).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);
    // The film that took the slot left the page (it was asked again): no room, no sixth card.
    const other = ['Q1', 'Q3', 'Q4', 'Q5', 'Q6'].map(card);
    expect(restoredItems(other, back)).toBeNull();
    // A card that left with no film to take its place comes back in its slot.
    const four = ['Q1', 'Q3', 'Q4', 'Q5'].map(card);
    expect(restoredItems(four, { ...back, next: null })?.map((i) => i.film.id)).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);
    expect(restoredItems([card('Q2'), ...four], { ...back, next: null })).toBeNull();
  });

  it('repeats no line of a card that stays or that an Undo can bring back', () => {
    const card = (n: number) => ({ film: { id: `Q${n}` }, whyKey: `title:Q${n}` });
    const keys = (...n: number[]) => n.map((i) => ({ filmId: `Q${i}`, key: `title:Q${i}` }));
    // Q9 took the slot of Q2, and its Undo is on the page.
    const swaps = [{ old: card(2), next: card(9) }];
    const items = [1, 9, 3, 4, 5].map(card);
    expect(heldLines(items, swaps, 'Q3')).toEqual(keys(1, 9, 4, 5, 2));
    // The Undo leaves with Q9, or is done once Q2 is back.
    expect(heldLines(items, swaps, 'Q9')).toEqual(keys(1, 3, 4, 5));
    expect(heldLines([1, 2, 3, 4, 5].map(card), swaps, 'Q3')).toEqual(keys(1, 2, 4, 5));
  });

  it('adds optional ids after the required ones, once each, while they fit', () => {
    expect(capExclude(['Q1'], ['Q1', 'Q2', 'Q2', 'Q3'])).toEqual(['Q1', 'Q2', 'Q3']);
    expect(capExclude(ids(1, 99), ['Q200', 'Q201'])).toEqual([...ids(1, 99), 'Q200']);
  });
});

it('a rating names the request of its own card, and none when that answer was not stored', () => {
  const items = [{ film: { id: 'Q1' }, requestId: 'later' }, { film: { id: 'Q2' }, requestId: null }];
  const page = { requestId: 'first' };
  expect(['Q1', 'Q2', 'Q3'].map((id) => requestOfCard(items, page, id))).toEqual(['later', undefined, 'first']);
});
