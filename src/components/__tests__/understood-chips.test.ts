import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { Understood } from '../../server/recommend-service.ts';
import { SeedModifiers, toggleModifier } from '../SeedModifiers.tsx';
import { UnderstoodChips } from '../UnderstoodChips.tsx';

const render = (understood: Understood) => renderToStaticMarkup(createElement(UnderstoodChips, { understood }));

describe('understood chips', () => {
  it('names the never genres and the ceiling that apply', () => {
    const html = render({ company: 'solo', moodId: 'scary', without: ['horror', 'thriller'], ceiling: 'gentle' });
    expect(html).toContain(`data-testid="understood-without">${t.understood.without(`${t.themes.horror.label} and ${t.themes.thriller.label}`)}<`);
    expect(html).toContain(`data-testid="understood-ceiling">${t.understood.ceiling.gentle}<`);
  });

  it('names a genre the request leaves out by its genre name when it is no theme', () => {
    const html = render({ company: 'solo', without: ['horror', 'western'] });
    expect(html).toContain(`data-testid="understood-without">${t.understood.without(`${t.themes.horror.label} and ${t.genres.western}`)}<`);
  });

  it('shows neither without answers that apply', () => {
    const html = render({ company: 'solo', moodId: 'scary' });
    expect(html).not.toContain('understood-without');
    expect(html).not.toContain('understood-ceiling');
  });

  it('names the person, the seed with its year, the decade and the meaning match', () => {
    const html = render({
      company: 'solo',
      person: { id: 'Q1', name: 'Denis Villeneuve', role: 'director' },
      seed: { filmId: 'Q2', title: 'Arrival', year: 2016, modifiers: [] },
      era: { from: 1980, to: 1989 },
      semantic: true,
    });
    expect(html).toContain('data-testid="understood-person">Director: Denis Villeneuve<');
    expect(html).toContain('>Like Arrival (2016)<');
    expect(html).toContain('data-testid="understood-era">The 1980s<');
    expect(html).toContain(`data-testid="understood-semantic">${t.understood.semantic}<`);
    expect(render({ company: 'solo', person: { id: 'Q3', name: 'Tilda Swinton', role: 'actor' } })).toContain('data-testid="understood-person">Actor: Tilda Swinton<');
    expect(render({ company: 'solo', seed: { filmId: 'Q2', title: 'Arrival', year: null, modifiers: [] } })).toContain('>Like Arrival<');
  });

  it('names a single year and the month new films start from', () => {
    expect(render({ company: 'solo', era: { from: 2025, to: 2025 } })).toContain('data-testid="understood-era">From 2025<');
    expect(render({ company: 'solo', releasedSince: '2024-12-01' })).toContain('data-testid="understood-released">Released since December 2024<');
  });

  it('leaves out what the request line already names', () => {
    const named = (understood: Understood) => renderToStaticMarkup(createElement(UnderstoodChips, { understood, named: true }));
    expect(named({ company: 'solo', moodId: 'scary', maxRuntimeMin: 120 })).toBe('');
    expect(named({ company: 'solo', seed: { filmId: 'Q2', title: 'Arrival', year: 2016, modifiers: ['lighter'] } })).toBe('');
    const html = named({ company: 'kids', moodId: 'scary', ceiling: 'gentle' });
    expect(html).toContain('understood-ceiling');
    expect(html).not.toContain(t.company.kids);
    expect(html).not.toContain(t.moods.scary.label);
  });

  it('puts the controls of the request first, also before there is an answer', () => {
    const withToggles = (understood?: Understood) => renderToStaticMarkup(createElement(UnderstoodChips, { understood, named: true }, createElement(SeedModifiers, { value: ['lighter'], onChange: () => {} })));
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
    expect(html).toContain('data-testid="understood-applied" data-value="slow">Slow pace<');
    expect(html).toContain('data-testid="understood-applied" data-value="not_scary">Not scary<');
    expect(html.match(/understood-applied/g)).toHaveLength(2);
  });

  it('lists each phrase left out with its reason, outside the chips', () => {
    const html = render({
      company: 'solo',
      dropped: [
        { phrase: 'newer', reason: 'needs_film' },
        { phrase: 'dark', reason: 'conflict', with: 'light' },
        { phrase: 'Le Salaire', reason: 'no_title' },
      ],
    });
    expect(html).toContain('data-testid="understood-dropped" data-reason="needs_film">“newer” needs a film to compare with, such as “like Arrival but newer”<');
    expect(html).toContain('data-reason="conflict">“dark” conflicts with “light” and was left out<');
    expect(html).toContain('data-reason="no_title">No film called “Le Salaire” in the catalog<');
    expect(html.indexOf('understood-dropped')).toBeGreaterThan(html.indexOf('</ul>'));
    expect(render({ company: 'solo' })).not.toContain('understood-dropped');
  });
});
