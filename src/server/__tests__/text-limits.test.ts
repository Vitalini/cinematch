import { describe, expect, it } from 'vitest';
import { recommendRequest } from '../public/schemas.ts';
import { recommendBody } from '../recommend-service.ts';
import { cleanQuery, MAX_QUERY, MAX_REQUEST } from '../text-limits.ts';

describe('the longest texts', () => {
  // The public API keeps its own number, frozen with its version: a new limit of the app must be a choice for both.
  it('are 300 characters for a request, in the app and in the public API, and 100 for a search', () => {
    expect([MAX_REQUEST, MAX_QUERY]).toEqual([300, 100]);
    for (const body of [recommendBody, recommendRequest]) {
      expect(body.safeParse({ text: 'a'.repeat(300) }).success).toBe(true);
      expect(body.safeParse({ text: 'a'.repeat(301) }).success).toBe(false);
    }
  });
});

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
