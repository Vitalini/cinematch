import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGE_ASKED_KEY, ageAsked, DISMISS_KEY, forgetAgeAsked, markAgeAsked, showAgeStep, SUMMARY_KEY, TASTE_NOTE_SCRIPT, VISITOR_SCRIPT, visitorOf } from '../visitor.ts';

/** Runs the two inline scripts as a browser would before the first paint, on fake globals. */
function firstPaint(store: Record<string, string>) {
  const root = { dataset: {} as Record<string, string> };
  const note = { textContent: '' };
  const localStorage = { getItem: (k: string) => store[k] ?? null };
  const document = { documentElement: root, currentScript: { previousElementSibling: note } };
  new Function('localStorage', 'document', VISITOR_SCRIPT)(localStorage, document);
  new Function('document', TASTE_NOTE_SCRIPT)(document);
  return { visitor: root.dataset.visitor, note: note.textContent };
}

describe('the first-paint visitor flag', () => {
  it('shows the banner on a first visit', () => {
    expect(firstPaint({})).toEqual({ visitor: 'new', note: '' });
  });

  it('shows the taste line with its count for a visitor with a tuned profile', () => {
    expect(firstPaint({ [SUMMARY_KEY]: '12,7' })).toEqual({ visitor: 'tuned', note: 'Tuned by 7 films you loved, disliked or added to your list.' });
    expect(firstPaint({ [SUMMARY_KEY]: '3,1' }).note).toBe('Tuned by 1 film you loved, disliked or added to your list.');
  });

  it('shows nothing after a dismissal, or for marks that tune nothing', () => {
    expect(firstPaint({ [DISMISS_KEY]: '1' }).visitor).toBe('none');
    expect(firstPaint({ [SUMMARY_KEY]: '4,0' }).visitor).toBe('none');
  });

  it('keeps the banner for a visitor with no marks who has not dismissed it', () => {
    expect(visitorOf('0,0', false)).toBe('new');
    expect(visitorOf('0,0', true)).toBe('none');
  });
});

describe('the year step', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A browser store on the test globals. */
  const browserStore = () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    return store;
  };

  it('shows while the profile has no year and this browser has not answered it', () => {
    expect(showAgeStep(null, false)).toBe(true);
    expect(showAgeStep(null, true)).toBe(false);
    expect(showAgeStep(1990, false)).toBe(false);
  });

  it('is answered once marked, keeps no year, and is asked again after the reset helper runs', () => {
    const store = browserStore();
    expect(ageAsked()).toBe(false);
    markAgeAsked();
    expect(ageAsked()).toBe(true);
    expect([...store.entries()]).toEqual([[AGE_ASKED_KEY, '1']]);
    forgetAgeAsked();
    expect(store.has(AGE_ASKED_KEY)).toBe(false);
    expect(showAgeStep(null, ageAsked())).toBe(true);
  });
});

