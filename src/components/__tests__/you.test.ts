import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { EMPTY_ABOUT } from '../../server/about-answers.ts';
import { aboutShort } from '../about-sentence.ts';
import type { ListEntry, ProfileListsData } from '../feedback-client.ts';
import { deletionText } from '../ResetProfile.tsx';

describe('the About you row', () => {
  it('names the year, the loved genres and the company, each only when answered', () => {
    expect(aboutShort(1964, { ...EMPTY_ABOUT, lovedGenres: ['drama', 'comedy'], watchWith: ['alone'] })).toBe(`Born 1964 · loves ${t.themes.drama.what} and ${t.themes.comedy.what} · watches alone`);
    expect(aboutShort(null, { ...EMPTY_ABOUT, watchWith: ['partner'] })).toBe('Watches with a partner');
    expect(aboutShort(1964, null)).toBe('Born 1964');
  });

  it('never leaves the row without a value', () => {
    expect(aboutShort(null, null)).toBe(t.you.aboutEmpty);
    expect(aboutShort(null, EMPTY_ABOUT)).toBe(t.you.aboutEmpty);
    expect(aboutShort(null, { ...EMPTY_ABOUT, intensity: 'gentle' })).toBe('A few answers saved');
  });
});

describe('what a deletion takes', () => {
  const entry = (kind: ListEntry['kind']) => ({ kind, rating: null }) as ListEntry;
  const none: ProfileListsData = { watchlist: [], history: [], hidden: [], not_this: [], series: [] };

  it('names the counts that are not zero; a seen film counts as rated, a series only when it is', () => {
    expect(deletionText({ ...none, history: [entry('love'), entry('seen'), entry('watched')], series: [{ rating: null }] as ProfileListsData['series'], watchlist: [entry('watchlist')] })).toBe(
      'This deletes 2 ratings, 1 saved film and everything else in your profile. It cannot be undone.',
    );
  });

  it('keeps the general wording for an empty profile', () => expect(deletionText(none)).toBe(t.reset.confirmBody));
});
