import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Every place that saves shows the reason: a plain "failed" line would hide a blocked cookie.
it('no component names the failed-save line itself', () => {
  const files = globSync('src/components/**/*.{ts,tsx}').filter((f) => !f.includes('__tests__'));
  expect(files.length).toBeGreaterThan(50);
  expect(files.filter((f) => readFileSync(f, 'utf8').includes('t.actions.failed'))).toEqual([]);
});

it('the About you step passes each failure through its reason', () => {
  const source = readFileSync('src/components/AboutYou.tsx', 'utf8');
  expect(source.match(/catch \(err\) \{(?:(?!catch)[^])*?saveFailure\(err\)/g)).toHaveLength(2);
  expect(source.match(/catch \(err\)/g)).toHaveLength(2);
});
