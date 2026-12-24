import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { ListEntry } from '../feedback-client.ts';
import { byMonth, inOrder } from '../list-view.ts';

const entry = (title: string, at: string, runtimeMin: number | null) => ({ film: { id: title, title, runtimeMin }, kind: 'watchlist', rating: null, at }) as ListEntry;
const titles = (entries: ListEntry[]) => entries.map((e) => e.film.title);

describe('the order of the saved films', () => {
  const films = [entry('Memento', '2026-12-03T12:00:00Z', 113), entry('Élite', '2026-12-05T12:00:00Z', null), entry('arrival', '2026-12-01T12:00:00Z', 116), entry('Once', '2026-12-04T12:00:00Z', 86)];

  it.each([
    ['newest', ['Élite', 'Once', 'Memento', 'arrival']],
    ['oldest', ['arrival', 'Memento', 'Once', 'Élite']],
    ['shortest', ['Once', 'Memento', 'arrival', 'Élite']],
    ['title', ['arrival', 'Élite', 'Memento', 'Once']],
  ] as const)('sorts %s first', (order, expected) => {
    expect(titles(inOrder(films, order))).toEqual(expected);
  });
});

describe('the months of History', () => {
  it('puts films and series together under one heading for each month, the newest first', () => {
    const rows = [
      { id: 'film', at: '2026-11-30T12:00:00Z' },
      { id: 'series', at: '2026-12-18T12:00:00Z' },
      { id: 'late', at: '2026-12-20T12:00:00Z' },
      { id: 'last year', at: '2025-12-18T12:00:00Z' },
    ];
    expect(byMonth(rows).map((m) => [m.month, m.rows.map((r) => r.id)])).toEqual([
      ['December 2026', ['late', 'series']],
      ['November 2026', ['film']],
      ['December 2025', ['last year']],
    ]);
    expect(t.lists.day(rows[1]!.at)).toBe('18 December');
  });
});
