import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { Understood } from '../../server/recommend-core.ts';
import { SeedModifiers, toggleModifier } from '../SeedModifiers.tsx';
import { NotUsed, UnderstoodChips } from '../UnderstoodChips.tsx';

/** A chip with a remove mark: the button that names what it removes, then the text. */
const removable = (testId: string, text: string, value = '') =>
  `data-testid="${testId}"${value && ` data-value="${value}"`}><button type="button" class="chip-toggle" aria-label="Remove “${text.replaceAll('\u00a0', ' ')}”">${text}<svg`;
const render = (understood: Understood, props: Partial<Parameters<typeof UnderstoodChips>[0]> = {}) => renderToStaticMarkup(createElement(UnderstoodChips, { understood, onDrop: () => {}, ...props }));
const notUsed = (understood: Understood) => renderToStaticMarkup(createElement(NotUsed, { understood }));

describe('the words that are not used', () => {
  const line = (unknown: string[], watch?: boolean) => renderToStaticMarkup(createElement(NotUsed, { understood: { company: 'solo', unknown }, watch }));

  it('send a person who typed a service to the panel of a film, only when the panel can name services', () => {
    for (const name of ['on Netflix', 'Disney+', 'hbo max', 'on Peacock']) {
      expect(line([name], true), name).toBe(`<ul class="dropped-list"><li class="note" data-testid="understood-service">${t.understood.service([name])}</li></ul>`);
      expect(line([name])).toBe(`<ul class="dropped-list"><li class="note" data-testid="understood-unknown">${t.understood.notUsed([name])}</li></ul>`);
    }
    expect(line(['subtitled', 'in 4k'], true)).toBe(line(['subtitled', 'in 4k']));
  });

  it('say of a service only that it sets no limit, and of the other words that nothing is known', () => {
    const html = line(['in 4k', 'on Netflix', 'Hulu'], true);
    expect(html).toContain(`>${t.understood.notUsed(['in 4k'])}<`);
    expect(html).toContain(`>${t.understood.service(['on Netflix', 'Hulu'])}<`);
    expect(t.understood.service(['on Netflix'])).not.toContain('does not know');
  });
});

describe('understood chips', () => {
  it('names the never genres and the ceiling that apply', () => {
    const html = render({ company: 'solo', moodId: 'scary', without: ['horror', 'thriller'], ceiling: 'gentle' });
    expect(html).toContain(`data-testid="understood-without">${t.understood.without(`${t.themes.horror.label} and ${t.themes.thriller.label}`)}<`);
    expect(html).toContain(`data-testid="understood-ceiling">${t.understood.ceiling.gentle}<`);
  });

  it('names a genre the request leaves out by its genre name when it is no theme', () => {
    const html = render({ company: 'solo', without: ['horror', 'western'] });
    expect(html).toContain(`data-testid="understood-without">${t.understood.without(`${t.themes.horror.label} and ${t.genres.western}`)}<`);
    // The words of the request can be taken back, the profile's genres cannot.
    const both = render({ company: 'solo', without: ['horror', 'western'], leftOut: ['western'] });
    expect(both).toContain(removable('understood-left-out', t.understood.without(t.genres.western!), 'western'));
    expect(both).toContain(`data-testid="understood-without">${t.understood.without(t.themes.horror.label)}<`);
  });

  it('names a country and a language the text limits, each with its own remove mark', () => {
    const html = render({
      company: 'solo',
      conditions: [
        { id: 'country_in:RU-SU', kind: 'country_in', codes: ['RU', 'SU'], names: ['Russia', 'the Soviet Union'] },
        { id: 'language_out:en', kind: 'language_out', codes: ['en'], names: ['English'] },
      ],
    });
    expect(html).toContain(removable('understood-origin', 'From Russia or the\u00a0Soviet\u00a0Union', 'country_in:RU-SU'));
    expect(html).toContain(removable('understood-origin', 'Not in English', 'language_out:en'));
  });

  it('gives each country and language left out a chip of its own, and keeps its name on one line', () => {
    const html = render({
      company: 'solo',
      conditions: [
        { id: 'country_out:GB-US', kind: 'country_out', codes: ['GB', 'US'], names: ['the United Kingdom', 'the United States'] },
        // The same country named twice is one chip.
        { id: 'country_out:US', kind: 'country_out', codes: ['US'], names: ['the United States'] },
        { id: 'language_out:en-fr', kind: 'language_out', codes: ['en', 'fr'], names: ['English', 'French'] },
      ],
    });
    const texts = [...html.matchAll(/data-testid="understood-origin" data-value="([^"]+)"><button[^>]*aria-label="([^"]+)">([^<]+)</g)].map(([, value, label, text]) => [value, label, text]);
    expect(texts).toEqual([
      ['country_out:GB', 'Remove “Not from the United Kingdom”', 'Not from the\u00a0United\u00a0Kingdom'],
      ['country_out:US', 'Remove “Not from the United States”', 'Not from the\u00a0United\u00a0States'],
      ['language_out:en', 'Remove “Not in English”', 'Not in English'],
      ['language_out:fr', 'Remove “Not in French”', 'Not in French'],
    ]);
  });

  it('shows neither without answers that apply', () => {
    const html = render({ company: 'solo', moodId: 'scary' });
    expect(html).not.toContain('understood-without');
    expect(html).not.toContain('understood-ceiling');
  });

  it('names the person, the seed, the decade and the meaning match', () => {
    const html = render({
      company: 'solo',
      person: { id: 'Q1', name: 'Denis Villeneuve', role: 'director' },
      seed: { filmId: 'Q2', title: 'Arrival', year: 2016, modifiers: [] },
      era: { from: 1980, to: 1989 },
      semantic: true,
    });
    expect(html).toContain(removable('understood-person', 'Director: Denis Villeneuve'));
    expect(html).toContain(removable('understood-seed', 'Close to Arrival'));
    expect(html).toContain(removable('understood-era', 'The 1980s'));
    expect(html).toContain(`data-testid="understood-semantic">${t.understood.semantic}<`);
    expect(render({ company: 'solo', person: { id: 'Q3', name: 'Tilda Swinton', role: 'actor' } })).toContain(removable('understood-person', 'Actor: Tilda Swinton'));
  });

  it('names a single year and the span of new films', () => {
    expect(render({ company: 'solo', era: { from: 2025, to: 2025 } })).toContain(removable('understood-era', 'Released 2025'));
    expect(render({ company: 'solo', releasedSince: '2024-12-01' })).toContain(removable('understood-released', 'Last 24 months'));
  });

  it('leaves out what the request line already names', () => {
    const named = (understood: Understood) => renderToStaticMarkup(createElement(UnderstoodChips, { understood, named: true, onDrop: () => {} }));
    expect(named({ company: 'solo', moodId: 'scary', maxRuntimeMin: 120 })).toBe('');
    expect(named({ company: 'solo', seed: { filmId: 'Q2', title: 'Arrival', year: 2016, modifiers: ['lighter'] } })).toBe('');
    const html = named({ company: 'kids', moodId: 'scary', ceiling: 'gentle' });
    expect(html).toContain('understood-ceiling');
    expect(html).not.toContain(t.company.kids);
    expect(html).not.toContain(t.moods.scary.label);
  });

  it('puts the controls of the request first, also before there is an answer', () => {
    const withToggles = (understood?: Understood) => renderToStaticMarkup(createElement(UnderstoodChips, { understood, named: true, onDrop: () => {} }, createElement(SeedModifiers, { value: ['lighter'], onChange: () => {} })));
    const waiting = withToggles();
    expect(waiting.match(/data-modifier=/g)).toHaveLength(4);
    expect(waiting).toMatch(/<button[^>]*aria-pressed="true"[^>]*data-modifier="lighter"/);
    expect(waiting.match(/aria-pressed="true"/g)).toHaveLength(1);
    const answered = withToggles({ company: 'kids', ceiling: 'gentle' });
    expect(answered.indexOf('data-modifier')).toBeLessThan(answered.indexOf('understood-ceiling'));
  });

  it('keeps lighter and darker apart, and a second tap takes a word off', () => {
    expect(toggleModifier([], 'lighter')).toEqual(['lighter']);
    expect(toggleModifier(['lighter', 'newer'], 'darker')).toEqual(['darker', 'newer']);
    expect(toggleModifier(['darker', 'newer'], 'newer')).toEqual(['darker']);
  });

  it('shows no meaning match on an answer with no picks by design', () => {
    expect(render({ company: 'solo', unclear: true, semantic: true })).not.toContain('understood-semantic');
    expect(render({ company: 'solo', series: { id: 'Q1', title: 'Breaking Bad' }, semantic: true })).not.toContain('understood-semantic');
    expect(render({ company: 'solo', didYouMean: { phrase: 'Arival', filmId: 'Q2', title: 'Arrival', year: 2016 }, semantic: true })).not.toContain('understood-semantic');
  });

  it('shows one item per applied word, with the word as its value', () => {
    const html = render({ company: 'solo', applied: ['slow', 'not_scary'] });
    expect(html).toContain(removable('understood-applied', 'Slow pace', 'slow'));
    expect(html).toContain(removable('understood-applied', 'Not scary', 'not_scary'));
    expect(html.match(/understood-applied/g)).toHaveLength(2);
  });

  it('lists each phrase left out with its reason', () => {
    const html = notUsed({
      company: 'solo',
      dropped: [
        { phrase: 'newer', reason: 'needs_film' },
        { phrase: 'dark', reason: 'conflict', with: 'light' },
        { phrase: 'Le Salaire', reason: 'no_title' },
      ],
    });
    expect(html).toContain('data-testid="understood-dropped" data-reason="needs_film">Not used: “newer”. It needs a film to compare with: type “like”, the title, then “but newer”.<');
    expect(html).toContain('data-reason="conflict">“dark” conflicts with “light” and was left out<');
    expect(html).toContain('data-reason="no_title">No film called “Le Salaire” in the catalog<');
    expect(notUsed({ company: 'solo' })).toBe('');
  });

  it('gives each part of a sentence a remove mark, and the company none', () => {
    const html = render({ company: 'solo', maxRuntimeMin: 120, conditions: [{ id: 'minutes:120', kind: 'minutes', max: 120 }], seed: { filmId: 'Q2', title: 'Arrival', year: 2016, modifiers: ['newer'] }, seedLimits: { fromYear: 2017 } });
    expect(html).toContain(removable('understood-seed', 'Close to Arrival'));
    expect(html).toContain(removable('understood-modifier', 'Released 2017 or later', 'newer'));
    expect(html).toContain(removable('understood-runtime', 'Up to 120 min', 'minutes:120'));
    expect(html).toContain('data-testid="understood-company">Solo<');
    expect(html.match(/<button/g)).toHaveLength(3);
  });

  it('gives the time limit of the form and the typed one a chip each', () => {
    const understood: Understood = { company: 'solo', maxRuntimeMin: 99, conditions: [{ id: 'minutes:99', kind: 'minutes', max: 99 }] };
    const html = render(understood, { form: { maxRuntimeMin: 120 } });
    expect(html).toContain(removable('understood-runtime', 'Up to 120 min', 'runtime'));
    expect(html).toContain(removable('understood-runtime', 'Up to 99 min', 'minutes:99'));
    expect(render({ company: 'solo', maxRuntimeMin: 90 }, { named: true, form: { maxRuntimeMin: 90 } })).toContain(removable('understood-runtime', 'Up to 90 min', 'runtime'));
  });

  it('gives "less widely known" of the form and the typed one a chip each', () => {
    const understood: Understood = { company: 'solo', lesserKnown: true, conditions: [{ id: 'lesser_known', kind: 'less_known' }] };
    const html = render(understood, { form: { familiarity: 'less' } });
    for (const part of ['familiarity', 'lesser_known']) expect(html).toContain(removable('understood-lesser-known', t.understood.lesserKnown, part));
    expect(render(understood).match(/understood-lesser-known/g)).toHaveLength(1);
    expect(render({ company: 'solo', lesserKnown: true }, { form: { familiarity: 'less' } })).toContain('data-value="familiarity"');
  });

  it('lets a typed With kids leave on a full page too', () => {
    expect(render({ company: 'kids', typedKids: true })).toContain(removable('understood-company', t.company.kids, 'company'));
    expect(render({ company: 'kids' })).not.toContain('<button');
  });

  it('h12: gives With kids of the text and of the form a chip each', () => {
    const html = render({ company: 'kids', typedKids: true }, { form: { company: 'kids' } });
    for (const part of ['company', 'form_company']) expect(html).toContain(removable('understood-company', t.company.kids, part));
    expect(html.match(/understood-company/g)).toHaveLength(2);
    for (const one of [render({ company: 'kids', typedKids: true }, { form: { company: 'solo' } }), render({ company: 'kids' }, { form: { company: 'kids' } })]) expect(one.match(/understood-company/g)).toHaveLength(1);
  });

  it('lets With kids leave only while it leaves the page short', () => {
    expect(render({ company: 'kids', limits: ['form_company'] }, { named: true })).toContain(removable('understood-company', t.company.kids, 'form_company'));
    expect(render({ company: 'kids' })).toContain(`data-testid="understood-company">${t.company.kids}<`);
  });

  it('says how the picks differ from the film when the film has no year or length', () => {
    const html = render({ company: 'solo', seed: { filmId: 'Q2', title: 'Arrival', year: null, modifiers: ['lighter', 'shorter', 'newer'] } });
    for (const text of ['Lighter than Arrival', 'Shorter than Arrival', 'Newer than Arrival']) expect(html).toContain(`>${text}<`);
  });

  it('names the words the catalog knows nothing about', () => {
    const html = notUsed({ company: 'solo', unknown: ['silent', 'with subtitles'] });
    expect(html).toContain('data-testid="understood-unknown">Not used: “silent”, “with subtitles” as a limit. CineMatch does not know this about its films.<');
  });
});
