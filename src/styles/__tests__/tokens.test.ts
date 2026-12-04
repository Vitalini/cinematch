import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const css = read('tokens.css');
const [main, fallback] = css.split('@supports not (color: light-dark(#000, #fff))') as [string, string];
const block = (selector: string) => fallback.slice(fallback.indexOf(selector)).split('}')[0]!;
const values = (text: string) => Object.fromEntries([...text.matchAll(/--([\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));

describe('colour tokens', () => {
  const pairs = [...main.matchAll(/^ {2}--([\w-]+): light-dark\((.+?), (.+)\);$/gm)].map((m) => [m[1]!, m[2]!, m[3]!] as const);

  it('have a plain light and dark copy for browsers without light-dark()', () => {
    expect(pairs.length).toBeGreaterThan(10);
    expect(values(block(':root {'))).toEqual(Object.fromEntries(pairs.map(([n, light]) => [n, light])));
    const dark = Object.fromEntries(pairs.map(([n, , d]) => [n, d]));
    expect(values(block(":root:not([data-theme='light']) {"))).toEqual(dark);
    expect(values(block(":root[data-theme='dark'] {"))).toEqual(dark);
  });
});

/** The interface stylesheets; `admin.css` keeps its own look. */
const SHEETS = ['base.css', 'layout.css', 'controls.css', 'cards.css', 'screens.css'] as const;

/** Every innermost rule of a stylesheet: its selector and its declarations, comments left out. */
function rules(text: string) {
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1]!.trim().replace(/\s+/g, ' '),
    declarations: [...m[2]!.matchAll(/([\w-]+)\s*:\s*([^;]+);?/g)].map((d) => ({ property: d[1]!, value: d[2]!.trim() })),
  }));
}

const parsed = SHEETS.map((sheet) => ({ sheet, rules: rules(read(sheet)) }));
const all = parsed.flatMap(({ sheet, rules }) => rules.flatMap((r) => r.declarations.map((d) => ({ sheet, selector: r.selector, ...d }))));
const where = (d: { sheet: string; selector: string; property: string; value: string }) => `${d.sheet} ${d.selector} { ${d.property}: ${d.value} }`;

describe('the type scale, weights and radii', () => {
  it('defines six sizes, three weights and three radii, with no larger size or radius left', () => {
    expect(css).not.toMatch(/--text-3xl|--radius-l\b/);
    expect(Object.keys(values(main)).filter((k) => k.startsWith('text-'))).toEqual(['text-xs', 'text-s', 'text-m', 'text-l', 'text-xl', 'text-2xl']);
    expect(Object.keys(values(main)).filter((k) => k.startsWith('radius-'))).toEqual(['radius-s', 'radius-m', 'radius-pill']);
    expect(values(main)).toMatchObject({ 'weight-regular': '400', 'weight-medium': '500', 'weight-semibold': '600' });
  });

  it('sets every font size from the scale, except on generated cover art', () => {
    const off = all.filter((d) => d.property === 'font-size' && !d.selector.includes('.cover') && !/^(var\(--text-(xs|s|m|l|xl|2xl)\)|inherit)$/.test(d.value));
    expect(off.map(where)).toEqual([]);
  });

  it('sets every font weight from the three weights', () => {
    const off = all.filter((d) => d.property === 'font-weight' && !/^(var\(--weight-(regular|medium|semibold)\)|400|500|600)$/.test(d.value));
    expect(off.map(where)).toEqual([]);
  });

  it('sets every corner radius from the three radii, and rounds only radio inputs fully', () => {
    const radius = /^(var\(--radius-(s|m|pill)\)|0)$/;
    const off = all.filter(
      (d) =>
        d.property === 'border-radius' &&
        d.value !== 'inherit' &&
        !(d.value === '50%' && d.selector.includes("input[type='radio']")) &&
        !(d.value.split(/\s+/).length <= 4 && d.value.split(/\s+/).every((v) => radius.test(v))),
    );
    expect(off.map(where)).toEqual([]);
  });
});

/** The rules whose selector list holds `selector`, across the interface stylesheets. */
const rulesFor = (selector: string) => parsed.flatMap(({ rules }) => rules.filter((r) => r.selector.split(/\s*,\s*/).includes(selector)));

describe('one selected state and little accent', () => {
  /** Every control that can be chosen shows it the same way: an ink fill with the page colour as text. */
  const SELECTED = [
    ".mood[aria-pressed='true']",
    '.segment input:checked + span',
    ".choice-chip[aria-pressed='true']",
    ".theme-chip[aria-pressed='true']",
    ".rating-choice-option[aria-checked='true']",
    ".action-primary[aria-pressed='true']",
    '.theme-option:has(input:checked)',
  ];

  it.each(SELECTED)('fills %s with ink', (selector) => {
    const set = Object.fromEntries(rulesFor(selector).flatMap((r) => r.declarations.map((d) => [d.property, d.value])));
    expect(set).toMatchObject({ background: 'var(--ink)', color: 'var(--bg)' });
  });

  /** The only fills in the accent: the primary button, the skip link, the Taste progress and the nav current marker. */
  const ACCENT_FILLS = new Set([
    '.button',
    '.button:disabled:hover',
    '.skip-link',
    '.progress-bar span',
    ".site-nav > ul > li > a[aria-current='page']::before",
    '.nav-more-button[data-current]::before',
  ]);

  it('fills nothing else with the accent', () => {
    const fills = all.filter((d) => /^background(-color)?$/.test(d.property) && /var\(--accent\)/.test(d.value));
    expect(fills.length).toBeGreaterThan(0);
    const off = fills.filter((d) => !d.selector.split(/\s*,\s*/).every((s) => ACCENT_FILLS.has(s)));
    expect(off.map(where)).toEqual([]);
  });
});
