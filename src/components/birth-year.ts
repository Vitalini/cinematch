import type { t } from '../i18n/index.ts';

export type BirthYearError = keyof typeof t.age.errors;

/** Why a typed year cannot be saved, or null: four digits, from 1900 to this year. */
export function birthYearError(value: string, thisYear: number): BirthYearError | null {
  const v = value.trim();
  if (!v) return 'empty';
  if (!/^\d{4}$/.test(v)) return 'digits';
  const year = Number(v);
  if (year < 1900) return 'early';
  return year > thisYear ? 'future' : null;
}
