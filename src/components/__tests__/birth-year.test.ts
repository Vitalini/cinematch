import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { birthYearError } from '../BirthYearField.tsx';

const THIS_YEAR = 2026;

describe('the year of birth field', () => {
  it('accepts four digits from 1900 to this year', () => {
    expect(birthYearError('1990', THIS_YEAR)).toBeNull();
    expect(birthYearError(' 1900 ', THIS_YEAR)).toBeNull();
    expect(birthYearError('2026', THIS_YEAR)).toBeNull();
  });

  it('names what is wrong with any other value', () => {
    expect(birthYearError('90', THIS_YEAR)).toBe('digits');
    expect(birthYearError('19900', THIS_YEAR)).toBe('digits');
    expect(birthYearError('19a0', THIS_YEAR)).toBe('digits');
    expect(birthYearError('1899', THIS_YEAR)).toBe('early');
    expect(birthYearError('2027', THIS_YEAR)).toBe('future');
  });

  it('asks for a year when Save is pressed on an empty field', () => {
    expect(birthYearError('', THIS_YEAR)).toBe('empty');
    expect(t.age.errors[birthYearError('  ', THIS_YEAR)!]).toBe('Enter a year, such as 1990.');
  });
});
