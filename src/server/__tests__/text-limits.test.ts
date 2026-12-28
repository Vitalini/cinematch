import { describe, expect, it } from 'vitest';
import { cleanQuery } from '../text-limits.ts';

describe('the search text', () => {
  it('is cut to 100 characters, without a space at an end', () => {
    expect(cleanQuery(`  ${'a'.repeat(101)}`)).toBe('a'.repeat(100));
    expect(cleanQuery(`${'a'.repeat(99)} night`)).toBe('a'.repeat(99));
    expect(cleanQuery(null)).toBe('');
  });

  it('can stand in an address: no half of a character is left at the cut', () => {
    expect(encodeURIComponent(cleanQuery(`${'a'.repeat(99)}😀`))).toBe('a'.repeat(99));
  });
});
