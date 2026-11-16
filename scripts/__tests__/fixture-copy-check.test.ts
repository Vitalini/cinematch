import { describe, expect, it } from 'vitest';
import { sharedRun } from '../fixture-copy-check.ts';

describe('copied-run check', () => {
  it('finds an 8-word run shared with the source, ignoring case and punctuation', () => {
    expect(sharedRun('He sets out, at last, to find the lost city of gold.', 'In the film he sets out at last to find the lost city.')).toBe(
      'he sets out at last to find the',
    );
  });

  it('accepts text that shares only shorter runs', () => {
    expect(sharedRun('A bear finds a family in London and a pop-up book.', 'A bear finds a family in London.')).toBeNull();
  });
});
