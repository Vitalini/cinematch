import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { Tonight } from '../Tonight.tsx';
import { filtersSummary, RUNTIMES } from '../TonightFilters.tsx';

const html = renderToStaticMarkup(createElement(Tonight));
/** The markup from the element that carries `testId` to the end of the page. */
const from = (testId: string) => html.slice(html.indexOf(`data-testid="${testId}"`));
const tagOf = (testId: string) => html.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';

describe('the filters row', () => {
  it('sums up the runtime and the company', () => {
    expect(filtersSummary('any', 'solo')).toBe('Any length · Solo');
    expect(filtersSummary('100', 'kids')).toBe('≤ 100 min · With kids');
    expect(filtersSummary('150', 'couple')).toBe('≤ 150 min · As a couple');
    for (const runtime of RUNTIMES)
      for (const company of ['solo', 'couple', 'kids'] as const) {
        const [length, who] = filtersSummary(runtime, company).split(' · ');
        expect(length).toBe(runtime === 'any' ? t.runtime.any : t.runtime.upTo(Number(runtime)));
        expect(who).toBe(t.company[company]);
      }
  });

  it('names the runtime alone until the company is known', () => {
    expect(filtersSummary('any', null)).toBe('Any length');
    expect(filtersSummary('90', null)).toBe('≤ 90 min');
  });

  it('starts closed, and controls the panel that holds the typed request and the limits', () => {
    const toggle = tagOf('filters-toggle');
    expect(toggle).toContain('aria-expanded="false"');
    expect(toggle).toContain('aria-controls="tonight-filters"');
    expect(from('filters-toggle')).toContain(t.tonight.filters);
    expect(from('filters-summary')).toMatch(/^data-testid="filters-summary">Any length</);
    const panel = tagOf('filters-panel');
    expect(panel).toContain('id="tonight-filters"');
    expect(panel).toContain('hidden=""');
    expect(panel).toContain('role="group"');
    expect(panel).toContain(`aria-label="${t.tonight.filtersGroup}"`);
    const inside = from('filters-panel');
    expect(inside).toContain(`>${t.tonight.textLabel}</label>`);
    expect(inside).toContain(`<legend>${t.runtime.legend}</legend>`);
    expect(inside).toContain(`<legend>${t.company.legend}</legend>`);
  });

  it('puts the moods before the filters row', () => {
    expect(html.indexOf('class="mood-grid"')).toBeLessThan(html.indexOf('data-testid="filters-toggle"'));
  });
});

describe('the first-visit line', () => {
  it('is one line with the way to Taste and "Not now"', () => {
    const line = html.slice(html.indexOf('data-testid="first-run"'), html.indexOf('</p>', html.indexOf('data-testid="first-run"')));
    expect(tagOf('first-run')).toMatch(/^<p /);
    expect(line).toContain(t.tonight.firstRunTitle);
    expect(line).toMatch(new RegExp(`<a[^>]*href="/onboarding"[^>]*>${t.tonight.firstRunAction}</a>`));
    expect(line).toMatch(new RegExp(`<button[^>]*type="button"[^>]*>${t.tonight.firstRunLater}</button>`));
  });
});
