import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capExclude, MAX_EXCLUDE } from '../pick-chain.ts';
import { askForMood, forget, noteShown, sessionIds, sessionMood } from '../session-picks.ts';

const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `Q${from + i}`);
const answer = (n: number) => ({ items: ids(1, n).map((id) => ({ film: { id } })) });

beforeEach(() => forget());

describe('the films shown in this visit', () => {
  it('takes part for mood requests only', () => {
    expect(sessionMood({ moodId: 'cozy' })).toBe('cozy');
    expect(sessionMood({ text: 'a heist film' })).toBeNull();
    expect(sessionMood({ moodId: 'cozy', text: 'with dogs' })).toBeNull();
    expect(sessionMood({ seed: { filmId: 'Q1' } })).toBeNull();
  });

  it('sends the films other moods showed, newest first, and not the mood’s own', () => {
    noteShown('cozy', ['Q1', 'Q2']);
    noteShown('funny', ['Q3', 'Q1']);
    noteShown('feel_good', ['Q4']);
    expect(sessionIds('k-cozy', 'cozy')).toEqual(['Q4', 'Q1', 'Q3']);
    expect(sessionIds('k-funny', 'funny')).toEqual(['Q4', 'Q2', 'Q1']);
  });

  it('sends the same list for the same request again, so the same five come back', () => {
    noteShown('cozy', ids(1, 5));
    const first = sessionIds('k-feel-good', 'feel_good');
    expect(first).toEqual(ids(1, 5).reverse());
    noteShown('feel_good', ids(6, 10));
    noteShown('funny', ids(11, 15));
    expect(sessionIds('k-feel-good', 'feel_good')).toEqual(first);
    // Another request of the same mood (other limits) starts its own list.
    expect(sessionIds('k-feel-good-90', 'feel_good')).toHaveLength(10);
  });

  it('fits the list beside the chain ids under the API limit, and the cap keeps every chain id', () => {
    noteShown('funny', ids(1, 200));
    const chain = ids(500, 597);
    const session = sessionIds('k', 'cozy', chain);
    expect(session).toEqual(['Q200', 'Q199']);
    expect(capExclude(chain, session)).toHaveLength(MAX_EXCLUDE);
    // A later page has more chain ids: the session part gives way from its end.
    expect(capExclude([...chain, 'Q600'], session)).toEqual([...chain, 'Q600', 'Q200']);
    expect(capExclude([...chain, 'Q600', 'Q601'], session)).toEqual([...chain, 'Q600', 'Q601']);
  });

  it('asks a short first page once more without the session ids, and sends none from then on', async () => {
    noteShown('funny', ['Q90', 'Q91']);
    const ask = vi.fn(async (exclude: string[]) => (exclude.length ? answer(3) : answer(5)));
    const got = await askForMood('k', 'cozy', 0, [], ask);
    expect(got.items).toHaveLength(5);
    expect(ask.mock.calls.map(([e]) => e)).toEqual([['Q91', 'Q90'], []]);
    expect(sessionIds('k', 'cozy')).toEqual([]);
    ask.mockClear();
    await askForMood('k', 'cozy', 0, [], ask);
    expect(ask.mock.calls.map(([e]) => e)).toEqual([[]]);
  });

  it('keeps a full first page, and a short later page, without asking again', async () => {
    noteShown('funny', ['Q90']);
    const full = vi.fn(async (_exclude: string[]) => answer(5));
    await askForMood('k1', 'cozy', 0, ['Q7'], full);
    expect(full.mock.calls.map(([e]) => e)).toEqual([['Q7', 'Q90']]);
    const short = vi.fn(async (_exclude: string[]) => answer(2));
    await askForMood('k1', 'cozy', 1, ids(1, 5), short);
    expect(short).toHaveBeenCalledTimes(1);
    expect(sessionIds('k1', 'cozy')).toEqual(['Q90']);
  });

  it('forgets everything on a reset', () => {
    noteShown('funny', ['Q1']);
    expect(sessionIds('k', 'cozy')).toEqual(['Q1']);
    forget();
    expect(sessionIds('k', 'cozy')).toEqual([]);
    expect(sessionIds('k2', 'cozy')).toEqual([]);
  });

  describe('storage', () => {
    const touched: string[] = [];
    const storage = new Proxy({}, { get: (_, name) => (touched.push(String(name)), () => null) });
    beforeEach(() => {
      touched.length = 0;
      vi.stubGlobal('localStorage', storage);
      vi.stubGlobal('sessionStorage', storage);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('stores nothing in the browser', async () => {
      noteShown('funny', ['Q1']);
      sessionIds('k', 'cozy');
      await askForMood('k', 'cozy', 0, [], async () => answer(5));
      forget();
      expect(touched).toEqual([]);
    });
  });
});
