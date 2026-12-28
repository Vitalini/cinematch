import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { EMPTY_ABOUT } from '../../server/about-answers.ts';
import { aboutShort } from '../about-sentence.ts';
import type { ListEntry, ProfileListsData } from '../feedback-client.ts';
import { deletionText } from '../ResetProfile.tsx';
import { YouMetrics, type Load } from '../You.tsx';
import type { Stats } from '../../server/stats.ts';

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

describe('the three numbers', () => {
  const stats = (time: Partial<Stats['time']> = {}): Load<Stats> => ({
    status: 'ready',
    data: { levels: { films: { loved: 12, ok: 9, notForMe: 3 }, series: { loved: 4, ok: 0, notForMe: 0 } }, time: { filmsMissingRuntime: 0, seriesMissingTime: 0, totalMinutes: 2700, estimated: false, ...time } } as Stats,
  });
  const render = (load: Load<Stats>) => renderToStaticMarkup(createElement(YouMetrics, { rated: { status: 'ready', data: 24 }, stats: load }));

  it('counts rated and loved films, and the time watched', () => {
    const html = render(stats());
    for (const shown of ['>24<', '>12<', '>1 d 21 h<']) expect(html).toContain(shown);
    expect(html).not.toContain(t.stats.about);
  });

  it('says "about" before an estimated time', () => expect(render(stats({ estimated: true }))).toContain(`${t.stats.about} </span>1 d 21 h`));

  it('leaves out a time that does not count every title', () => {
    expect(render(stats({ filmsMissingRuntime: 1 }))).not.toContain(t.stats.time);
    expect(render(stats({ seriesMissingTime: 1 }))).not.toContain(t.stats.time);
  });

  it('shows no zero for numbers that did not load', () => {
    const html = render({ status: 'error', message: t.stats.error });
    expect(html).toContain('>24<');
    expect(html.match(new RegExp(t.you.failedValue, 'g'))).toHaveLength(2);
  });
});
