import { t } from '../i18n/index.ts';
import type { ListEntry } from './feedback-client.ts';

/** The orders of the saved films; the first one is the default. */
export const LIST_ORDERS = ['newest', 'oldest', 'shortest', 'title'] as const;
export type ListOrder = (typeof LIST_ORDERS)[number];

const newestFirst = (a: { at: string }, b: { at: string }) => Date.parse(b.at) - Date.parse(a.at);

const COMPARE: Record<ListOrder, (a: ListEntry, b: ListEntry) => number> = {
  newest: newestFirst,
  oldest: (a, b) => newestFirst(b, a),
  // A film without a known length stands last.
  shortest: (a, b) => (a.film.runtimeMin ?? Number.MAX_VALUE) - (b.film.runtimeMin ?? Number.MAX_VALUE) || newestFirst(a, b),
  title: (a, b) => a.film.title.localeCompare(b.film.title, 'en'),
};

export const inOrder = (entries: readonly ListEntry[], order: ListOrder): ListEntry[] => [...entries].sort(COMPARE[order]);

/** Rows of any kind under the month of their mark, the newest month and row first. */
export function byMonth<T extends { at: string }>(rows: readonly T[]): Array<{ month: string; rows: T[] }> {
  const months: Array<{ month: string; rows: T[] }> = [];
  for (const row of [...rows].sort(newestFirst)) {
    const month = t.lists.month(row.at);
    const last = months.at(-1);
    if (last?.month === month) last.rows.push(row);
    else months.push({ month, rows: [row] });
  }
  return months;
}
