import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { EMPTY_ABOUT, type AboutYou } from '../../server/about-answers.ts';
import { AboutSummary } from '../AboutSummary.tsx';
import { aboutSentence } from '../about-sentence.ts';
import { AboutYou as AboutYouForm } from '../AboutYou.tsx';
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

  it('in its compact form keeps the heading for screen readers on a phone and the whole sentence in the text', () => {
    const html = renderToStaticMarkup(createElement(AboutSummary, { about: answers, onEdit: () => {}, compact: true }));
    expect(html).toContain('class="about-summary about-summary-compact"');
    expect(html).toMatch(new RegExp(`<h2 class="field-label visually-hidden-narrow" id="[^"]+">${t.aboutYou.summaryTitle}</h2>`));
    expect(html).toContain(`data-testid="about-summary-text">${aboutSentence(answers)}<`);
    expect(summary(answers)).toContain(`<h2 class="field-label" id=`);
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

describe('the About you form', () => {
  const form = (mode: 'first' | 'edit', birthYear: number | null = null, about: AboutYou | null = null) =>
    renderToStaticMarkup(createElement(AboutYouForm, { initial: { birthYear, about }, mode, onDone: () => {} }));
  /** The chips of one question, as value and state. */
  const chipsOf = (html: string, testId: string) => {
    const group = html.slice(html.indexOf(`data-testid="${testId}"`)).split('</fieldset>')[0]!;
    return [...group.matchAll(/<button[^>]*data-value="(\w+)"[^>]*>/g)].map((m) => ({ value: m[1]!, pressed: m[0].includes('aria-pressed="true"'), disabled: m[0].includes('disabled=""') }));
  };
  const yearValue = (html: string) => html.match(/<input[^>]*data-testid="about-year-input"[^>]*>/)?.[0].match(/value="(\d*)"/)?.[1];
  const button = (html: string, testId: string) => html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>([^<]*)<`))?.[1];

  const questions = (html: string) => [...html.matchAll(/data-testid="(about-(?:year|watch|loved|more|never|eras|intensity|films))"/g)].map((m) => m[1]);

  it('asks five questions on one screen and keeps the never genres and the eras behind "More questions"', () => {
    const html = form('first');
    expect(questions(html)).toEqual(['about-year', 'about-watch', 'about-loved', 'about-more', 'about-intensity', 'about-films']);
    expect(chipsOf(html, 'about-loved')).toHaveLength(11);
    const more = html.match(/<button[^>]*data-testid="about-more"[^>]*>/)![0];
    expect(more).toContain('aria-expanded="false"');
    // The panel is not on the page while closed, so the button names no element it controls.
    expect(more).not.toContain('aria-controls');
    expect(html).toContain(`<span>${t.aboutYou.more}</span><span class="filters-summary">${t.aboutYou.moreHint}</span>`);
    expect(html).not.toContain('about-more-panel');
    expect(chipsOf(html, 'about-never')).toEqual([]);
  });

  it('opens "More questions" by itself when a saved answer is in it, with the seven questions in order', () => {
    for (const about of [{ ...EMPTY_ABOUT, eras: ['classics'] }, { ...EMPTY_ABOUT, neverGenres: ['horror'] }] as AboutYou[]) {
      const html = form('edit', null, about);
      expect(questions(html)).toEqual(['about-year', 'about-watch', 'about-loved', 'about-more', 'about-never', 'about-eras', 'about-intensity', 'about-films']);
      const more = html.match(/<button[^>]*data-testid="about-more"[^>]*>/)![0];
      expect(more).toContain('aria-expanded="true"');
      expect(html).toMatch(new RegExp(`<div class="about-more-panel" id="${more.match(/aria-controls="([^"]+)"/)![1]}" data-testid="about-more-panel">`));
      expect(chipsOf(html, 'about-eras').map((c) => c.value)).toEqual(['classics', '1970s_80s', '1990s_2000s', '2010s_now']);
    }
    // Loved genres and other answers alone leave it closed.
    expect(form('edit', 1990, { ...EMPTY_ABOUT, lovedGenres: ['drama'], watchWith: ['kids'], intensity: 'gentle' })).toContain('aria-expanded="false"');
  });

  it('has Continue and Skip on the first visit, Save and Cancel in edit mode', () => {
    const first = form('first');
    expect(first).toContain('data-mode="first"');
    expect([button(first, 'about-continue'), button(first, 'about-skip')]).toEqual([t.aboutYou.continue, t.aboutYou.skip]);
    const edit = form('edit');
    expect(edit).toContain('data-mode="edit"');
    expect([button(edit, 'about-continue'), button(edit, 'about-skip')]).toEqual([t.aboutYou.save, t.aboutYou.cancel]);
  });

  it('brings its own page head: an eyebrow (hidden on a phone), the one h1 that names the section, and the one lead line', () => {
    for (const [mode, title] of [['first', t.aboutYou.title], ['edit', t.aboutYou.editTitle]] as const) {
      const html = form(mode);
      expect(html.match(/<h1[ >]/g)).toHaveLength(1);
      expect(html).not.toMatch(/<h2[ >]/);
      const h1 = html.match(/<h1 [^>]*>([^<]*)<\/h1>/)!;
      expect(h1[1]).toBe(title);
      const id = h1[0].match(/id="([^"]+)"/)![1];
      expect(html).toContain(`aria-labelledby="${id}"`);
      expect(html).toContain(`<p class="eyebrow visually-hidden-narrow">${t.aboutYou.eyebrow}</p>`);
      expect(html).toContain(`<p class="lead">${t.aboutYou.lead}</p>`);
      expect(html).not.toContain(t.onboarding.title);
    }
  });

  it('never disables Continue for missing answers, and keeps the error line an alert', () => {
    const html = form('first');
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="about-continue"/);
    expect(html).toMatch(/<p[^>]*role="alert"[^>]*data-testid="about-status"/);
  });

  it('turns off the other loved genres at five', () => {
    const five: AboutYou = { ...EMPTY_ABOUT, lovedGenres: ['action', 'comedy', 'drama', 'crime', 'fantasy'] };
    const loved = chipsOf(form('edit', null, five), 'about-loved');
    expect(loved.filter((c) => c.pressed).map((c) => c.value)).toEqual(['action', 'comedy', 'drama', 'crime', 'fantasy']);
    expect(loved.filter((c) => c.disabled).map((c) => c.value)).toEqual(['science_fiction', 'horror', 'thriller', 'romance', 'animation', 'documentary']);
    expect(form('edit', null, five)).toMatch(/<legend>Genres you love <span[^>]*data-testid="about-loved-count">5 of 5 chosen<\/span><\/legend>/);
  });

  it('keeps a genre out of both lists', () => {
    const html = form('edit', null, { ...EMPTY_ABOUT, lovedGenres: ['comedy'], neverGenres: ['horror'] });
    expect(chipsOf(html, 'about-never').filter((c) => c.disabled).map((c) => c.value)).toEqual(['comedy']);
    expect(chipsOf(html, 'about-loved').filter((c) => c.disabled).map((c) => c.value)).toEqual(['horror']);
  });

  it('fills edit mode with the stored answers and the year', () => {
    const stored: AboutYou = { watchWith: ['partner', 'kids'], lovedGenres: ['drama'], neverGenres: ['horror'], eras: ['classics'], intensity: 'some_tension' };
    const html = form('edit', 1990, stored);
    expect(yearValue(html)).toBe('1990');
    expect(chipsOf(html, 'about-watch').filter((c) => c.pressed).map((c) => c.value)).toEqual(['partner', 'kids']);
    expect(chipsOf(html, 'about-never').filter((c) => c.pressed).map((c) => c.value)).toEqual(['horror']);
    expect(chipsOf(html, 'about-eras').filter((c) => c.pressed).map((c) => c.value)).toEqual(['classics']);
    const radios = [...html.matchAll(/<input type="radio"[^>]*>/g)].map((m) => m[0]);
    expect(radios.filter((r) => r.includes('checked=""')).map((r) => r.match(/data-value="(\w+)"/)![1])).toEqual(['some_tension']);
  });

  it('starts the first visit with nothing chosen', () => {
    const html = form('first');
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).not.toContain('checked=""');
    expect(yearValue(html)).toBe('');
  });
});
