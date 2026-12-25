import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME_BG } from '../../app/theme.ts';

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const css = read('tokens.css');
const [main, fallback] = css.split('@supports not (color: light-dark(#000, #fff))') as [string, string];
const block = (selector: string) => fallback.slice(fallback.indexOf(selector)).split('}')[0]!;
const values = (text: string) => Object.fromEntries([...text.matchAll(/--([\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));

/** The first block, without the sizes of a laptop. */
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
  it('has six type sizes and the page title, and a size of its own for each large or small part', () => {
    expect(family('text')).toEqual({
      '2xs': '0.8125rem', xs: '0.875rem', s: '1rem', m: '1.125rem', l: '1.375rem', xl: '1.8125rem', '2xl': 'clamp(2.375rem, 8vw, 4.25rem)',
      tab: '0.75rem', control: '0.875rem', facts: '0.9375rem', reason: '1.25rem', brand: '1.3125rem', question: '3.1875rem', film: '3.375rem', 'film-long': '1.875rem',
    });
    expect(family('leading')).toEqual({ xs: '1.43', s: '1.42', m: '1.42', l: '1.2', xl: '1.06', heading: '1.06' });
    expect(family('weight')).toEqual({ regular: '400', reason: '540', medium: '550', control: '620', heading: '700', semibold: '700', current: '720', brand: '760' });
    expect(family('tracking')).toEqual({ text: '-0.015em', heading: '-0.045em', brand: '-0.055em', question: '-0.062em' });
  });

  it('has eight spaces, six radii, one shadow, and one target and focus size for each use', () => {
    expect(family('space')).toEqual({ 1: '0.25rem', 2: '0.5rem', 3: '0.75rem', 4: '1rem', 5: '1.5rem', 6: '2rem', 7: '3rem', 8: '4rem' });
    expect(family('radius')).toEqual({ s: '11px', mark: '13px', m: '18px', l: '22px', dock: '29px', pill: '999px' });
    expect(Object.keys(family('shadow'))).toEqual(['tint', 'dock']);
    expect(values(root)).toMatchObject({
      gutter: 'clamp(17px, 5.1vw, 80px)', tap: '44px', 'tap-main': '46px', 'tap-large': '56px', 'dock-gap': '10px', tabbar: '76px', content: '1440px', measure: '40rem',
      'focus-ring': '3px solid var(--focus)', 'focus-offset': '3px', 'focus-halo': '0 0 0 3px var(--bg)', 'dur-fast': '180ms',
    });
  });

  it('gives a laptop larger one-use sizes', () => {
    expect(values(main.split('@media (min-width: 1000px)')[1]!.split('}')[0]!)).toEqual({
      'text-tab': '0.9375rem', 'text-control': '1rem', 'text-facts': '1.1875rem', 'text-reason': '1.875rem', 'text-brand': '1.5rem',
      'text-question': 'clamp(4.625rem, 6.3vw, 6.125rem)', 'text-film': 'clamp(5rem, 7.8vw, 7.125rem)', 'text-film-long': '4.125rem', 'tap-main': '50px',
    });
  });

  it('has the interface colours', () => {
    expect(Object.fromEntries(pairs.flatMap(([n, ...v]) => (/^(block|shadow)-/.test(n) ? [] : [[n, v]])))).toEqual({
      bg: ['#f6f5f3', '#0e0e15'], surface: ['#ffffff', '#1b1b25'], 'surface-2': ['#e9e7e7', '#262630'], 'surface-3': ['#dcdadb', '#33333c'],
      ink: ['#16141e', '#fffaf7'], 'ink-muted': ['#565460', '#c0bdc9'], rule: ['#d9d7d8', '#32323d'], 'rule-strong': ['#7d7b83', '#757586'],
      accent: ['#a53318', '#ff9e79'], 'accent-ink': ['#ffffff', '#291110'], 'accent-soft': ['#f7e4dc', '#3a2522'], 'accent-strong': ['#842810', '#ffb99d'],
      cta: ['#ae3717', '#ff9269'], 'cta-ink': ['#ffffff', '#291110'], 'cta-hover': ['#842810', '#ffa887'],
      focus: ['#993615', '#ffae83'], track: ['#8b8990', '#696979'], signal: ['#651d09', '#ffb693'],
      danger: ['#a8123f', '#ff8fa3'], 'danger-ink': ['#ffffff', '#2b0713'], inverse: ['#16141e', '#fffaf7'], 'inverse-ink': ['#f6f5f3', '#0e0e15'],
    });
    expect(family('night')).toEqual({ ink: '#ffffff', accent: '#ffac88', shade: 'color-mix(in srgb, var(--night) 75%, transparent)' });
    expect(values(root).night).toBe('#090a18');
  });

  it('has the title block colours', () => {
    expect(Object.fromEntries(pairs.flatMap(([n, ...v]) => (n.startsWith('block-') ? [[n.slice(6), v]] : [])))).toEqual({
      'warm-light': ['#e9ddc4', '#64563b'], 'warm-mid': ['#cebfa0', '#4a3e26'], 'warm-deep': ['#4a3b19', '#2e2511'],
      'rose-light': ['#eed8d6', '#685250'], 'rose-mid': ['#d4bab7', '#4d3a38'], 'rose-deep': ['#4f3634', '#312220'],
      'blue-light': ['#d3dfef', '#4c596a'], 'blue-mid': ['#b4c2d5', '#36414f'], 'blue-deep': ['#303e51', '#1e2733'],
      'violet-light': ['#e0dbea', '#5a5564'], 'violet-mid': ['#c3becf', '#413d4a'], 'violet-deep': ['#3f3a4b', '#28242f'],
      'green-light': ['#d4e3d4', '#4d5d4d'], 'green-mid': ['#b5c7b4', '#364436'], 'green-deep': ['#304330', '#1f2a1f'],
      ink: ['#16141e', '#ffffff'],
    });
    expect(values(root)).toMatchObject({ 'block-neutral': 'var(--surface-2)', 'block-ink-deep': '#ffffff' });
  });

  it('repeats the page background in the theme-color values, and the dark one in the manifest', () => {
    const [, light, dark] = pairs.find(([n]) => n === 'bg')!;
    expect(THEME_BG).toEqual({ light, dark });
    const manifest = JSON.parse(readFileSync(new URL('../../../public/manifest.webmanifest', import.meta.url), 'utf8')) as Record<string, unknown>;
    expect(manifest).toMatchObject({ background_color: dark, theme_color: dark });
  });
});

/** The tokens of one family as a stylesheet writes them. */
const uses = (prefix: string) => new Set(Object.keys(family(prefix)).map((name) => `var(--${prefix}-${name})`));
const SIZES = uses('text');
const WEIGHTS = uses('weight');

describe('the use of the scale', () => {
  it('sets every font size from the scale', () => {
    const off = all.filter((d) => d.property === 'font-size' && !(d.value === 'inherit' || SIZES.has(d.value)));
    expect(off.map(where)).toEqual([]);
  });

  it('keeps the 12 px size for the words of the dock', () => {
    expect(all.filter((d) => d.value.includes('--text-tab')).map((d) => d.selector)).toEqual(['.site-nav a']);
  });

  it('sets every font weight from the weight tokens', () => {
    const off = all.filter((d) => d.property === 'font-weight' && !WEIGHTS.has(d.value));
    expect(off.map(where)).toEqual([]);
  });

  it('has no capitals, no added letter spacing, and no shadow but the dock and the focus halo', () => {
    const off = all.filter(
      (d) =>
        (d.property === 'text-transform' && d.value === 'uppercase') ||
        (d.property === 'letter-spacing' && !/^(0|inherit|var\(--tracking-\w+\))$/.test(d.value)) ||
        (/shadow$/.test(d.property) && !/^(none|var\(--(shadow-dock|focus-halo)\))$/.test(d.value)),
    );
    expect(off.map(where)).toEqual([]);
  });

  it('sets every corner radius from the radius tokens, and rounds only radio inputs fully', () => {
    const radius = /^(var\(--radius-(s|mark|m|l|dock|pill)\)|0)$/;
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
    ".choice-chip[aria-pressed='true']",
    ".theme-chip[aria-pressed='true']",
    ".view-switch a[aria-current='page']",
  ];

  it.each(VIEWS)('fills %s with the inverse colour', (selector) => {
    expect(style(selector)).toMatchObject({ background: 'var(--inverse)', color: 'var(--inverse-ink)', 'font-weight': 'var(--weight-semibold)' });
  });

  it('lifts the chosen segment off its grey track, with a line that is not colour alone', () => {
    expect(style('.segment input:checked + span')).toMatchObject({ background: 'var(--surface)', 'border-color': 'var(--rule-strong)', 'font-weight': 'var(--weight-semibold)' });
  });

  it('fills the main button with its own colour', () => {
    expect(style('.button')).toMatchObject({ background: 'var(--cta) border-box', color: 'var(--cta-ink)', 'border-radius': 'var(--radius-pill)' });
  });

  it('shows a chosen value in the accent', () => {
    expect(style(".mood-grid .mood[aria-pressed='true']")).toMatchObject({ background: 'var(--accent-soft)', 'border-color': 'var(--accent)' });
    expect(style(".chip-toggle[aria-pressed='true']")).toMatchObject({ background: 'var(--accent-soft)', 'border-color': 'var(--accent)', 'font-weight': 'var(--weight-semibold)' });
    expect(style(".rating-choice-option[aria-checked='true']")).toMatchObject({ background: 'var(--accent)', color: 'var(--accent-ink)', 'font-weight': 'var(--weight-semibold)' });
    for (const s of [".action-primary[aria-pressed='true']", ".action-seen[aria-pressed='true']"])
      expect(style(s)).toMatchObject({ background: 'var(--accent-soft)', 'border-color': 'var(--accent)', 'font-weight': 'var(--weight-semibold)' });
  });

  /** The only fills in the accent: a chosen rating and the Taste progress. */
  const ACCENT_FILLS = new Set([
    ".rating-choice-option[aria-checked='true']",
    '.progress-bar span',
  ]);

  it('fills nothing else with the accent', () => {
    const fills = all.filter((d) => /^background(-color)?$/.test(d.property) && /var\(--accent\)/.test(d.value));
    expect(fills.length).toBeGreaterThan(0);
    const off = fills.filter((d) => !d.selector.split(/\s*,\s*/).every((s) => ACCENT_FILLS.has(s)));
    expect(off.map(where)).toEqual([]);
  });
});
