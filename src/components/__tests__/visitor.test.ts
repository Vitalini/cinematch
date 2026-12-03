import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_ABOUT } from '../../server/about-answers.ts';
import { ABOUT_ASKED_KEY, aboutAsked, DISMISS_KEY, forgetAboutAsked, markAboutAsked, showAboutStep, SUMMARY_KEY, TASTE_NOTE_SCRIPT, VISITOR_SCRIPT, visitorOf } from '../visitor.ts';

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

describe('the About you step', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A browser store on the test globals. */
  const browserStore = () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    return store;
  };
  const fresh = { birthYear: null, about: null };

  it('shows only for a profile with no answers and no year, in a browser that has not been asked', () => {
    expect(showAboutStep(fresh, false)).toBe(true);
    expect(showAboutStep(fresh, true)).toBe(false);
    expect(showAboutStep({ birthYear: 1990, about: null }, false)).toBe(false);
    expect(showAboutStep({ birthYear: null, about: { ...EMPTY_ABOUT, intensity: 'gentle' } }, false)).toBe(false);
  });

  it('keeps the year step flag, holds no answer, and is asked again after the reset helper runs', () => {
    const store = browserStore();
    expect(ABOUT_ASKED_KEY).toBe('cinematch.ageAsked');
    expect(aboutAsked()).toBe(false);
    markAboutAsked();
    expect(aboutAsked()).toBe(true);
    expect([...store.entries()]).toEqual([[ABOUT_ASKED_KEY, '1']]);
    forgetAboutAsked();
    expect(store.has(ABOUT_ASKED_KEY)).toBe(false);
    expect(showAboutStep(fresh, aboutAsked())).toBe(true);
  });
});
