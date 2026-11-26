'use client';

import { Search, SearchX } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { genreLabel, t } from '../../i18n/index.ts';
import type { TitleRowView } from '../../server/admin/titles.ts';
import { query } from './admin-client.ts';
import { DataTable, Pager, type Column } from './DataTable.tsx';
import { useAdminData, useDebounced } from './hooks.ts';
import { TitleEditor, type TitleKey } from './TitleEditor.tsx';
import { AdminHeader, EmptyState, ErrorState, LoadingState, Pill } from './ui.tsx';

const tt = t.admin.titles;
const FLAGS = ['hidden', 'edited', 'added', 'missingPlot', 'missingAxes'] as const;
const SORTS = ['relevance', 'title', 'year', 'popularity', 'edited'] as const;
type Flag = (typeof FLAGS)[number];
type Kind = 'all' | 'film' | 'series';

interface ListResponse {
  total: number;
  page: number;
  pageSize: number;
  rows: TitleRowView[];
}

function StatusBadges({ row }: { row: TitleRowView }) {
  return (
    <span className="admin-badges">
      {row.hidden && <Pill tone="danger">{tt.flags.hidden}</Pill>}
      {row.edited && <Pill tone="accent">{tt.flags.edited}</Pill>}
      {row.added && <Pill tone="ok">{tt.flags.added}</Pill>}
      {row.hasPlot === false && <Pill>{tt.flags.missingPlot}</Pill>}
      {row.hasAxes === false && <Pill>{tt.flags.missingAxes}</Pill>}
    </span>
  );
}

const COLUMNS: Column<TitleRowView>[] = [
  {
    key: 'title',
    label: tt.columns.title!,
    render: (r) => (
      <span className="admin-row-title">
        <span>{r.title}</span>
        <small>
          {r.kind === 'film' ? tt.film : tt.seriesKind} · {r.id}
        </small>
      </span>
    ),
  },
  { key: 'year', label: tt.columns.year!, numeric: true, render: (r) => r.year ?? '–' },
  { key: 'runtime', label: tt.columns.runtime!, numeric: true, render: (r) => (r.runtimeMin ? t.admin.minutes(r.runtimeMin) : '–') },
  { key: 'genres', label: tt.columns.genres!, wideOnly: true, render: (r) => r.genres.slice(0, 3).map(genreLabel).join(', ') || '–' },
  { key: 'popularity', label: tt.columns.popularity!, numeric: true, wideOnly: true, render: (r) => t.admin.count(r.popularity) },
  { key: 'status', label: tt.columns.status!, render: (r) => <StatusBadges row={r} /> },
];

/** The Titles screen: search, filters, sort, pages of 50, and the editor for the open row. */
export function TitlesScreen() {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [flags, setFlags] = useState<ReadonlySet<Flag>>(new Set());
  const [sort, setSort] = useState<(typeof SORTS)[number]>('relevance');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<TitleKey | null>(null);
  const searchId = useId();
  const sortId = useId();

  // A link from Add title opens a stored title: `?q=<title>&open=film:Q42`.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const [k, id] = (p.get('open') ?? '').split(':');
    if (p.get('q')) setQ(p.get('q')!);
    if ((k === 'film' || k === 'series') && id) setOpen({ kind: k, id });
  }, []);

  const debouncedQ = useDebounced(q.trim(), 300);
  useEffect(() => setPage(1), [debouncedQ, kind, flags, sort]);
  const path = `/titles${query({
    q: debouncedQ,
    kind: kind === 'all' ? undefined : kind,
    sort,
    page,
    ...Object.fromEntries([...flags].map((f) => [f, true])),
  })}`;
  const list = useAdminData<ListResponse>(path);
  const toggle = (f: Flag) =>
    setFlags((prev) => {
      const next = new Set(prev);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });
  const clear = () => {
    setQ('');
    setKind('all');
    setFlags(new Set());
  };
  const data = list.data;

  return (
    <>
      <AdminHeader title={tt.title} lead={tt.lead} />
      <div className="admin-titles" data-open={open != null}>
        <div className="admin-titles-list">
          <div className="admin-toolbar" role="search">
            <div className="admin-toolbar-row">
              <div className="admin-search">
                <label className="visually-hidden" htmlFor={searchId}>
                  {tt.search}
                </label>
                <Search className="icon" aria-hidden="true" />
                <input id={searchId} type="search" className="search-input" placeholder={tt.searchPlaceholder} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
              </div>
            </div>
            <div className="admin-toolbar-row">
              <div className="admin-chips" role="group" aria-label={tt.kind}>
                {(['all', 'film', 'series'] as const).map((k) => (
                  <button key={k} type="button" className="admin-chip" aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {tt.kinds[k]}
                  </button>
                ))}
              </div>
              <div className="admin-chips" role="group" aria-label={tt.filters}>
                {FLAGS.map((f) => (
                  <button key={f} type="button" className="admin-chip" aria-pressed={flags.has(f)} onClick={() => toggle(f)}>
                    {tt.flags[f]}
                  </button>
                ))}
              </div>
              <div className="admin-sort">
                <label className="field-label" htmlFor={sortId}>
                  {tt.sort}
                </label>
                <select id={sortId} className="select" value={sort} onChange={(e) => setSort(e.target.value as (typeof SORTS)[number])}>
                  {SORTS.map((s) => (
                    <option key={s} value={s}>
                      {tt.sorts[s]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {data && (
              <p className="admin-count" aria-live="polite">
                {tt.total(data.total)}
              </p>
            )}
          </div>

          {list.error ? (
            <ErrorState error={list.error} onRetry={list.reload} />
          ) : !data ? (
            <LoadingState />
          ) : data.rows.length === 0 ? (
            <EmptyState
              Icon={SearchX}
              title={tt.emptyTitle}
              text={tt.emptyText}
              action={
                <button type="button" className="button button-ghost button-small" onClick={clear}>
                  {tt.clear}
                </button>
              }
            />
          ) : (
            <>
              <DataTable
                caption={tt.title}
                columns={COLUMNS}
                rows={data.rows}
                rowKey={(r) => `${r.kind}:${r.id}`}
                onOpen={(r) => setOpen({ kind: r.kind, id: r.id })}
                openLabel={(r) => tt.open(r.title)}
                selectedKey={open ? `${open.kind}:${open.id}` : null}
                busy={list.loading}
              />
              <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
            </>
          )}
        </div>
        {open && <TitleEditor key={`${open.kind}:${open.id}`} titleKey={open} onClose={() => setOpen(null)} onChanged={list.reload} />}
      </div>
    </>
  );
}
