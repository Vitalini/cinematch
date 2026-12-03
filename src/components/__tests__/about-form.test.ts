import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { EMPTY_ABOUT, type AboutYou } from '../../server/about-answers.ts';
import { AboutSummary } from '../AboutSummary.tsx';
import { aboutSentence } from '../about-sentence.ts';
import { ChoiceChips } from '../ChoiceChips.tsx';

const answers: AboutYou = { ...EMPTY_ABOUT, lovedGenres: ['comedy'], intensity: 'gentle' };
const summary = (about: AboutYou | null, onEdit?: () => void) => renderToStaticMarkup(createElement(AboutSummary, { about, onEdit }));

describe('the starting-point block', () => {
  it('shows the sentence with an Edit link to the form when answers are stored', () => {
    const html = summary(answers);
    expect(html).toContain('data-state="filled"');
    expect(html).toContain(`data-testid="about-summary-text">${aboutSentence(answers)}<`);
    const link = html.match(/<a [^>]*>Edit<\/a>/)?.[0] ?? '';
    expect(link).toContain('href="/onboarding?about=edit"');
    expect(link).toContain('data-testid="about-edit"');
  });

  it('opens the form in place with a button when it is given onEdit', () => {
    const html = summary(answers, () => {});
    expect(html).toMatch(/<button type="button"[^>]*data-testid="about-edit"[^>]*>Edit<\/button>/);
    expect(html).not.toContain('href=');
  });

  it('invites a viewer with no answers', () => {
    const html = summary(null);
    expect(html).toContain('data-state="invite"');
    expect(html).toContain(t.aboutYou.inviteLead);
    expect(html).toContain(`>${t.aboutYou.invite}</a>`);
  });
});

describe('choice chips', () => {
  const options = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
    { value: 'c', label: 'Gamma' },
  ] as const;
  const html = renderToStaticMarkup(createElement(ChoiceChips<'a' | 'b' | 'c'>, { legend: 'Pick', options, selected: ['b'], disabled: (v) => v === 'c', onToggle: () => {}, testId: 'group' }));
  const chips = [...html.matchAll(/<button[^>]*>/g)].map((m) => m[0]);

  it('marks the chosen chips as pressed, with a check, and the others as not', () => {
    expect(html).toContain('<fieldset class="choice-question" data-testid="group"><legend>Pick</legend>');
    expect(chips.map((c) => c.match(/aria-pressed="(\w+)"/)![1])).toEqual(['false', 'true', 'false']);
    expect(html.match(/<svg/g)).toHaveLength(1);
  });

  it('turns off only the chips its rule disables', () => {
    expect(chips.map((c) => c.includes('disabled=""'))).toEqual([false, false, true]);
    expect(chips.every((c) => c.includes('data-testid="about-chip"'))).toBe(true);
  });
});
