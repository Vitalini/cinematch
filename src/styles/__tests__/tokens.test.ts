import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../tokens.css', import.meta.url), 'utf8');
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
