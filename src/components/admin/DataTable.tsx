'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { t } from '../../i18n/index.ts';

export interface Column<T> {
  key: string;
  label: string;
  render(row: T): ReactNode;
  /** Right-aligned tabular numbers. */
  numeric?: boolean;
  /** Left out of the card layout on narrow screens. */
  wideOnly?: boolean;
}

/**
 * A table in its own scroll box with a sticky header. Below 640 px each row becomes a card with
 * the column names as labels, so the page never scrolls sideways. The first column is the row's
 * name; with `onOpen` it is a button that opens the row.
 */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  onOpen,
  openLabel,
  selectedKey,
  busy,
}: {
  caption: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey(row: T): string;
  onOpen?(row: T): void;
  openLabel?(row: T): string;
  selectedKey?: string | null;
  busy?: boolean;
}) {
  const [first, ...rest] = columns;
  return (
    <div className="admin-table-box" aria-busy={busy || undefined}>
      <table className="admin-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={c.numeric ? 'num' : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row);
            return (
              <tr key={key} aria-selected={selectedKey === key || undefined} onClick={onOpen ? () => onOpen(row) : undefined}>
                <th scope="row" className="admin-cell-main">
                  {onOpen ? (
                    <button type="button" className="admin-row-open" aria-label={openLabel?.(row)} onClick={(e) => (e.stopPropagation(), onOpen(row))}>
                      {first!.render(row)}
                    </button>
                  ) : (
                    first!.render(row)
                  )}
                </th>
                {rest.map((c) => (
                  <td key={c.key} data-label={c.label} className={[c.numeric ? 'num' : '', c.wideOnly ? 'wide-only' : ''].join(' ').trim() || undefined}>
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Previous and next with "Page n of m"; hidden when everything fits on one page. */
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage(page: number): void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="admin-pager" aria-label={t.admin.titles.page(page, pages)}>
      <button type="button" className="button button-ghost button-small" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label={t.admin.titles.previous}>
        <ChevronLeft className="icon" aria-hidden="true" />
      </button>
      <span className="note">{t.admin.titles.page(page, pages)}</span>
      <button type="button" className="button button-ghost button-small" onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label={t.admin.titles.next}>
        <ChevronRight className="icon" aria-hidden="true" />
      </button>
    </nav>
  );
}
