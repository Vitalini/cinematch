import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME_BG } from '../../app/theme.ts';

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const css = read('tokens.css');
const [main, fallback] = css.split('@supports not (color: light-dark(#000, #fff))') as [string, string];
const block = (selector: string) => fallback.slice(fallback.indexOf(selector)).split('}')[0]!;
const values = (text: string) => Object.fromEntries([...text.matchAll(/--([\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));

/** The first block, without the wide-screen gutter. */
const root = main.split('@media')[0]!;
const pairs = [...root.matchAll(/^ {2}--([\w-]+): light-dark\((.+?), (.+)\);$/gm)].map((m) => [m[1]!, m[2]!, m[3]!] as const);

describe('colour tokens', () => {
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

/** The tokens of one family, by the part of the name after the prefix. */
const family = (prefix: string) =>
  Object.fromEntries(Object.entries(values(root)).flatMap(([k, v]) => (k!.startsWith(`${prefix}-`) ? [[k!.slice(prefix.length + 1), v]] : [])));

describe('the token values', () => {
  it('has seven type sizes with a line height for each, and three weights', () => {
    expect(family('text')).toEqual({ xs: '0.875rem', s: '1rem', m: '1.125rem', l: '1.375rem', xl: '1.75rem', '2xl': '2.125rem', '3xl': '2.75rem' });
    expect(family('leading')).toEqual({ xs: '1.43', s: '1.5', m: '1.44', l: '1.27', xl: '1.14', '2xl': '1.18', '3xl': '1.09' });
    expect(family('weight')).toEqual({ regular: '400', medium: '500', semibold: '600' });
  });

  it('has eight spaces, three radii, no shadow, and one target and focus size for each use', () => {
    expect(family('space')).toEqual({ 1: '0.25rem', 2: '0.5rem', 3: '0.75rem', 4: '1rem', 5: '1.5rem', 6: '2rem', 7: '3rem', 8: '4rem' });
    expect(family('radius')).toEqual({ s: '4px', m: '8px', pill: '999px' });
    expect(values(root)).toMatchObject({
      'shadow-s': 'none', 'shadow-m': 'none', 'shadow-l': 'none',
      gutter: '1.25rem', tap: '44px', 'tap-main': '48px', 'tap-large': '56px', tabbar: '64px', content: '1180px', measure: '40rem',
      'focus-ring': '3px solid var(--accent)', 'focus-offset': '2px', 'dur-fast': '150ms',
    });
    expect(main).toMatch(/@media \(min-width: 1000px\) \{\s*:root \{\s*--gutter: 2\.5rem;/);
  });

  it('has the interface colours', () => {
    expect(Object.fromEntries(pairs.flatMap(([n, ...v]) => (/^(block|shadow)-/.test(n) ? [] : [[n, v]])))).toEqual({
      bg: ['#f5f5f1', '#131615'], surface: ['#ffffff', '#1c201f'], 'surface-2': ['#e9ebe6', '#282d2b'], 'surface-3': ['#dde0da', '#323836'],
      ink: ['#1b1d1c', '#eceeea'], 'ink-muted': ['#535956', '#adb4b0'], rule: ['#d8dbd4', '#343a38'], 'rule-strong': ['#767d79', '#7f8884'],
      accent: ['#14565c', '#86cbc8'], 'accent-ink': ['#ffffff', '#0c2224'], 'accent-soft': ['#d9e9e8', '#1f3c3d'], 'accent-strong': ['#0e4045', '#a9dcd9'],
      danger: ['#a3262b', '#ff9a93'], 'danger-ink': ['#ffffff', '#2a0b09'], inverse: ['#1b1d1c', '#eceeea'], 'inverse-ink': ['#f5f5f1', '#131615'],
    });
  });

  it('has the title block colours', () => {
    expect(Object.fromEntries(pairs.flatMap(([n, ...v]) => (n.startsWith('block-') ? [[n.slice(6), v]] : [])))).toEqual({
      'warm-light': ['#e9ddc4', '#64563b'], 'warm-mid': ['#cebfa0', '#4a3e26'], 'warm-deep': ['#4a3b19', '#2e2511'],
      'rose-light': ['#eed8d6', '#685250'], 'rose-mid': ['#d4bab7', '#4d3a38'], 'rose-deep': ['#4f3634', '#312220'],
      'blue-light': ['#d3dfef', '#4c596a'], 'blue-mid': ['#b4c2d5', '#36414f'], 'blue-deep': ['#303e51', '#1e2733'],
      'violet-light': ['#e0dbea', '#5a5564'], 'violet-mid': ['#c3becf', '#413d4a'], 'violet-deep': ['#3f3a4b', '#28242f'],
      'green-light': ['#d4e3d4', '#4d5d4d'], 'green-mid': ['#b5c7b4', '#364436'], 'green-deep': ['#304330', '#1f2a1f'],
      ink: ['#1b1d1c', '#ffffff'],
    });
    expect(values(root)).toMatchObject({ 'block-neutral': 'var(--surface-2)', 'block-ink-deep': '#ffffff' });
  });

  it('repeats the page background in the theme-color values and the manifest', () => {
    const [, light, dark] = pairs.find(([n]) => n === 'bg')!;
    expect(THEME_BG).toEqual({ light, dark });
    const manifest = JSON.parse(readFileSync(new URL('../../../public/manifest.webmanifest', import.meta.url), 'utf8')) as Record<string, unknown>;
    expect(manifest).toMatchObject({ background_color: light, theme_color: light });
  });
});

describe('the use of the scale', () => {

  it('sets every font size from the scale', () => {
    const off = all.filter((d) => d.property === 'font-size' && !/^(var\(--text-(xs|s|m|l|xl|2xl|3xl)\)|inherit)$/.test(d.value));
    expect(off.map(where)).toEqual([]);
  });

  it('sets every font weight from the three weights', () => {
    const off = all.filter((d) => d.property === 'font-weight' && !/^(var\(--weight-(regular|medium|semibold)\)|400|500|600)$/.test(d.value));
    expect(off.map(where)).toEqual([]);
  });

  it('has no capitals, no added letter spacing and no shadow', () => {
    const off = all.filter(
      (d) =>
        (d.property === 'text-transform' && d.value === 'uppercase') ||
        (d.property === 'letter-spacing' && !/^(0|normal|inherit)$/.test(d.value)) ||
        (/shadow$/.test(d.property) && d.value !== 'none'),
    );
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

describe('two chosen states and little accent', () => {
  const style = (selector: string) => Object.fromEntries(rulesFor(selector).flatMap((r) => r.declarations.map((d) => [d.property, d.value])));

  /** A chosen view, answer or filter: the inverse fill. */
  const VIEWS = [
    '.segment input:checked + span',
    ".choice-chip[aria-pressed='true']",
    ".theme-chip[aria-pressed='true']",
    ".view-switch a[aria-current='page']",
  ];

  it.each(VIEWS)('fills %s with the inverse colour', (selector) => {
    expect(style(selector)).toMatchObject({ background: 'var(--inverse)', color: 'var(--inverse-ink)', 'font-weight': 'var(--weight-semibold)' });
  });

  it('shows a chosen value in the accent', () => {
    expect(style(".mood-grid .mood[aria-pressed='true']")).toMatchObject({ background: 'var(--accent-soft)', 'border-color': 'var(--accent)' });
    expect(style(".chip-toggle[aria-pressed='true']")).toMatchObject({ background: 'var(--accent-soft)', 'border-color': 'var(--accent)', 'font-weight': 'var(--weight-semibold)' });
    expect(style(".rating-choice-option[aria-checked='true']")).toMatchObject({ background: 'var(--accent)', color: 'var(--accent-ink)', 'font-weight': 'var(--weight-semibold)' });
    for (const s of [".action-primary[aria-pressed='true']", ".action-seen[aria-pressed='true']"])
      expect(style(s)).toMatchObject({ background: 'var(--accent-soft)', 'border-color': 'var(--accent)', 'font-weight': 'var(--weight-semibold)' });
  });

  /** The only fills in the accent: the main button, the skip link, a chosen rating, the Taste progress and the nav current marker. */
  const ACCENT_FILLS = new Set([
    '.button',
    '.button:disabled:hover',
    '.skip-link',
    ".rating-choice-option[aria-checked='true']",
    '.progress-bar span',
    ".site-nav > ul > li > a[aria-current='page']::before",
  ]);

  it('fills nothing else with the accent', () => {
    const fills = all.filter((d) => /^background(-color)?$/.test(d.property) && /var\(--accent\)/.test(d.value));
    expect(fills.length).toBeGreaterThan(0);
    const off = fills.filter((d) => !d.selector.split(/\s*,\s*/).every((s) => ACCENT_FILLS.has(s)));
    expect(off.map(where)).toEqual([]);
  });
});
