import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetForNewYear, forgetProfile } from '../forget-visit.ts';
import { recentSearches, rememberSearch } from '../recent-searches.ts';
import { forget, noteShown, sessionIds } from '../session-picks.ts';
import { forgetRequest, hasEarlierRatings, keepRequest, lastRequest, noteRating } from '../tonight-session.ts';
import { aboutAsked, markAboutAsked } from '../visitor.ts';
import { closeStrip, noteUse, VISITS_KEY, STRIP_CLOSED_KEY } from '../visits.ts';

const request = { query: { kind: 'like', filmId: 'Q1', title: 'Sicario', year: 2015, modifiers: [] }, runtime: 'any', company: null, preset: null, drop: [] } as const;
let store: Map<string, string>;
/** What the browser still holds. The films shown are the ones another mood would leave out. */
const held = () => ({
  request: lastRequest() !== null,
  searches: recentSearches(),
  ratings: hasEarlierRatings(),
  shown: sessionIds(crypto.randomUUID(), 'tense'),
  visits: store.has(VISITS_KEY) || store.has(STRIP_CLOSED_KEY),
  asked: aboutAsked(),
});

describe('what a browser forgets', () => {
  const router = { refresh: vi.fn() };
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    router.refresh.mockClear();
    keepRequest(request);
    rememberSearch('sicario');
    noteRating('Q2', null, { kind: 'love', rating: null });
    noteShown('cozy', ['Q3']);
    noteUse(Date.now());
    closeStrip([{ listedAt: '2026-12-20T06:00:00.000Z' }]);
    markAboutAsked();
  });
  afterEach(() => {
    forget();
    forgetRequest();
    vi.unstubAllGlobals();
  });

  it('a new year of birth takes the request, the searches and the kept pages; the own ratings stay', () => {
    forgetForNewYear(router);
    expect(held()).toEqual({ request: false, searches: [], ratings: true, shown: ['Q3'], visits: true, asked: true });
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it('the memory of another tab ends with it, and a request made after it is kept', () => {
    // Another tab keeps its own memory and shares only the storage: here a copy of the module.
    vi.resetModules();
    return import('../tonight-session.ts').then((tab) => {
      tab.keepRequest(request);
      expect(tab.lastRequest()).toEqual(request);
      forgetForNewYear(router);
      expect(tab.lastRequest()).toBeNull();
      tab.keepRequest(request);
      expect(tab.lastRequest()).toEqual(request);
    });
  });

  it('another profile takes all of it', () => {
    forgetProfile(router);
    expect(held()).toEqual({ request: false, searches: [], ratings: false, shown: [], visits: false, asked: false });
    expect(router.refresh).toHaveBeenCalledOnce();
  });
});
