import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../tokens.css', import.meta.url), 'utf8').split('@supports')[0]!;

/** The value of a token in one theme (0 light, 1 dark), through `light-dark()` and `var()`. */
function colour(name: string, theme: 0 | 1): string {
  const value = css.match(new RegExp(`^ {2}--${name}: ([^;]+);`, 'm'))?.[1];
  if (!value) throw new Error(`no token --${name}`);
  const other = value.match(/^var\(--([\w-]+)\)$/);
  if (other) return colour(other[1]!, theme);
  return value.match(/^light-dark\((.+), (.+)\)$/)?.[theme + 1] ?? value;
}

/** Relative luminance and contrast by WCAG 2. */
const luminance = (hex: string) => {
  if (!/^#[0-9a-f]{6}$/.test(hex)) throw new Error(`not a plain colour: ${hex}`);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

const FAMILIES = ['warm', 'rose', 'blue', 'violet', 'green'];

/** Text colour, then the fills it stands on. */
const TEXT: [string, string[]][] = [
  ['ink', ['bg', 'surface', 'surface-2', 'surface-3', 'accent-soft', 'block-neutral']],
  ['ink-muted', ['bg', 'surface', 'surface-2', 'surface-3', 'accent-soft']],
  ['accent', ['bg', 'surface', 'surface-2', 'accent-soft']],
  ['accent-ink', ['accent', 'accent-strong']],
  ['accent-strong', ['bg']],
  ['danger', ['bg', 'surface']],
  ['danger-ink', ['danger']],
  ['inverse-ink', ['inverse']],
  ['block-ink', FAMILIES.flatMap((f) => [`block-${f}-light`, `block-${f}-mid`])],
  ['block-ink-deep', FAMILIES.map((f) => `block-${f}-deep`)],
];
const BORDERS: [string, string[]][] = [['rule-strong', ['bg', 'surface', 'surface-2', 'accent-soft']]];

const cases = (table: [string, string[]][]) =>
  (['light', 'dark'] as const).flatMap((theme, i) => table.flatMap(([front, backs]) => backs.map((back) => [front, back, theme, i as 0 | 1] as const)));

describe('contrast', () => {
  it('computes the two ends of the scale', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it.each(cases(TEXT))('text %s on %s, %s, is at least 4.5', (front, back, _theme, i) => {
    expect(contrast(colour(front, i), colour(back, i))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(cases(BORDERS))('border %s on %s, %s, is at least 3', (front, back, _theme, i) => {
    expect(contrast(colour(front, i), colour(back, i))).toBeGreaterThanOrEqual(3);
  });
});
