import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { Tonight } from '../Tonight.tsx';
import { limitsLine } from '../TonightFilters.tsx';

const html = renderToStaticMarkup(createElement(Tonight));
/** The markup from the element that carries `testId` to the end of the page. */
const from = (testId: string) => html.slice(html.indexOf(`data-testid="${testId}"`));
const tagOf = (testId: string) => html.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';

describe('the limits line', () => {
  it('names the company, then the length', () => {
    expect(limitsLine(null, 'solo')).toBe('Solo · Any length');
    expect(limitsLine(120, 'solo')).toBe('Solo · up to 120 min');
    expect(limitsLine(100, 'kids')).toBe('With kids · up to 100 min');
    expect(limitsLine(null, 'couple')).toBe('As a couple · Any length');
  });

  it('names the length alone until the company is known', () => {
    expect(limitsLine(null, null)).toBe('Any length');
    expect(limitsLine(90, null)).toBe('Up to 90 min');
  });

  it('says less widely known last', () => {
    expect(limitsLine(100, 'solo', true)).toBe('Solo · up to 100 min · less widely known');
    expect(limitsLine(null, null, true)).toBe('Any length · less widely known');
  });

  it('keeps room for the longest company, hidden and out of the line itself', () => {
    const longest = Object.values(t.company).filter((name) => name === t.company.solo || name === t.company.couple || name === t.company.kids).sort((a, b) => b.length - a.length)[0];
    expect(html).toContain(`<span class="limits-room" aria-hidden="true">${longest} · ${t.runtime.any}</span>`);
  });

  it('starts closed, and controls the panel with the company, the length and "Done"', () => {
    const toggle = tagOf('filters-toggle');
    expect(toggle).toContain('aria-expanded="false"');
    expect(toggle).toContain('aria-controls="tonight-filters"');
    expect(from('filters-toggle')).toContain(`>${t.tonight.changeLimits}</button>`);
    expect(from('limits-line')).toMatch(/^data-testid="limits-line">Any length</);
    const panel = tagOf('filters-panel');
    expect(panel).toContain('id="tonight-filters"');
    expect(panel).toContain('hidden=""');
    expect(panel).toContain('role="group"');
    expect(panel).toContain(`aria-label="${t.tonight.limitsGroup}"`);
    const inside = from('filters-panel');
    expect(inside.indexOf(`<legend>${t.company.legend}</legend>`)).toBeGreaterThan(-1);
    expect(inside.indexOf(`<legend>${t.runtime.legend}</legend>`)).toBeGreaterThan(inside.indexOf(`<legend>${t.company.legend}</legend>`));
    expect(inside).toContain(`<legend>${t.familiarity.legend}</legend>`);
    expect(inside).toContain(`>${t.tonight.limitsDone}</button>`);
  });

  it('stands under the text field, which is always there, and over the first-visit line and the moods', () => {
    const order = ['class="text-input"', 'data-testid="limits-line"', 'data-testid="first-run"', 'class="mood-grid"'].map((m) => html.indexOf(m));
    expect(order.every((at) => at > -1)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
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
