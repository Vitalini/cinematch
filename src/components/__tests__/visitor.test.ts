import { describe, expect, it } from 'vitest';
import { DISMISS_KEY, SUMMARY_KEY, TASTE_NOTE_SCRIPT, VISITOR_SCRIPT, visitorOf } from '../visitor.ts';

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
