import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOODS } from '../../engine/moods.ts';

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

/** Text colour, then the fills it stands on. */
const TEXT: [string, string[]][] = [
  ['ink', ['bg', 'surface', 'surface-2', 'surface-3', 'accent-soft']],
  ['ink-muted', ['bg', 'surface', 'surface-2', 'surface-3', 'accent-soft']],
  ['accent', ['bg', 'surface', 'surface-2', 'surface-3', 'accent-soft']],
  ['accent-ink', ['accent', 'accent-strong']],
  ['accent-strong', ['bg']],
  ['cta-ink', ['cta', 'cta-hover', 'cta-off']],
  ['danger', ['bg', 'surface', 'surface-2']],
  ['danger-ink', ['danger']],
  ['inverse-ink', ['inverse']],
  ['night-ink', ['night']],
  ['night-accent', ['night']],
];
/** Control borders, the focus ring, and the marks of a scale. */
const MARKS: [string, string[]][] = [
  ['rule-strong', ['bg', 'surface', 'surface-2', 'accent-soft']],
  ['focus', ['bg', 'surface', 'surface-2']],
  ['signal', ['track']],
  ['track', ['bg', 'surface']],
];

const cases = (table: [string, string[]][]) =>
  (['light', 'dark'] as const).flatMap((theme, i) => table.flatMap(([front, backs]) => backs.map((back) => [front, back, theme, i as 0 | 1] as const)));

/** `front` at `share` over `back`, as `color-mix(in srgb)` gives it. */
const mixed = (front: string, back: string, share: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(front.slice(i, i + 2), 16) * share + parseInt(back.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('');

describe('contrast', () => {
  it('computes the two ends of the scale', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it.each(cases(TEXT))('text %s on %s, %s, is at least 4.5', (front, back, _theme, i) => {
    expect(contrast(colour(front, i), colour(back, i))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(cases(MARKS))('mark %s on %s, %s, is at least 3', (front, back, _theme, i) => {
    expect(contrast(colour(front, i), colour(back, i))).toBeGreaterThanOrEqual(3);
  });

  it.each([0, 1] as const)('the track fails on the grey fill (theme %i), so a scale never stands there', (i) => {
    expect(contrast(colour('track', i), colour('surface-2', i))).toBeLessThan(3);
  });

  it.each(MOODS.flatMap(({ id }) => [[id, 0], [id, 1]] as const))('the icon of the mood %s is at least 4.5 on its own tint (theme %i)', (id, i) => {
    const spot = colour(`mood-${id}`, i);
    for (const back of ['bg', 'surface']) expect(contrast(spot, mixed(spot, colour(back, i), 0.12)), back).toBeGreaterThanOrEqual(4.5);
  });

  it('text over a picture passes on the shade even where the picture is white', () => {
    const share = Number(css.match(/--night-shade: color-mix\(in srgb, var\(--night\) (\d+)%, transparent\)/)![1]) / 100;
    const shade = mixed(colour('night', 0), '#ffffff', share);
    for (const text of ['night-ink', 'night-accent']) expect(contrast(colour(text, 0), shade), text).toBeGreaterThanOrEqual(4.5);
  });
});
