'use client';

import { t } from '../../i18n/index.ts';
import type { Overview as OverviewData } from '../../server/admin/overview.ts';
import { useAdminData } from './hooks.ts';
import { JobProgress } from './JobProgress.tsx';
import { AdminHeader, ErrorState, LoadingState, MeterRow } from './ui.tsx';

const o = t.admin.overview;

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat-tile">
      <dt>{label}</dt>
      <dd className="stat-value">{value}</dd>
      {note && <dd className="stat-note">{note}</dd>}
    </div>
  );
}

/** Counts, catalog version, model state, coverage, hand curation, data folder size and the last job. */
export function Overview() {
  const { data, error, loading, reload } = useAdminData<OverviewData>('/overview');
  return (
    <>
      <AdminHeader title={o.title} lead={o.lead} />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        loading && <LoadingState />
      ) : (
        <div className="admin-overview">
          <dl className="stat-tiles admin-tiles">
            <Tile label={o.films} value={t.admin.count(data.counts.films)} />
            <Tile label={o.series} value={t.admin.count(data.counts.series)} />
            <Tile label={o.profiles} value={t.admin.count(data.counts.profiles)} />
            <Tile label={o.marks} value={t.admin.count(data.counts.marks)} />
          </dl>

          <section className="panel admin-facts" aria-labelledby="ov-catalog">
            <h2 className="section-title" id="ov-catalog">
              {o.catalog}
            </h2>
            <dl className="admin-dl">
              <div>
                <dt>{o.version}</dt>
                <dd className="admin-mono">{data.catalogVersion}</dd>
              </div>
              <div>
                <dt>{o.model}</dt>
                <dd>
                  <span className={`admin-dot admin-dot-${data.model}`} aria-hidden="true" />
                  {o.modelStates[data.model] ?? data.model}
                </dd>
              </div>
              <div>
                <dt>{o.dataSize}</dt>
                <dd>{data.dataBytes == null ? o.dataSizeNone : t.admin.bytes(data.dataBytes)}</dd>
              </div>
              <div>
                <dt>{o.curation}</dt>
                <dd>
                  {o.hidden} {t.admin.count(data.admin.hidden)} · {o.edited} {t.admin.count(data.admin.edited)} · {o.added} {t.admin.count(data.admin.added)}
                </dd>
              </div>
              {data.watch && (
                <div>
                  <dt>{o.watch}</dt>
                  <dd>{o.watchDays(data.watch.lastFetched, data.watch.showsUntil)}</dd>
                </div>
              )}
            </dl>
          </section>

          <section className="panel" aria-labelledby="ov-films">
            <h2 className="section-title" id="ov-films">
              {o.filmCoverage}
            </h2>
            <p className="note">{o.coverageNote}</p>
            <ul className="bar-list admin-meters">
              {Object.entries(data.coverage.films).map(([k, v]) => (
                <MeterRow key={k} label={o.cover[k] ?? k} value={v} />
              ))}
            </ul>
          </section>

          <section className="panel" aria-labelledby="ov-series">
            <h2 className="section-title" id="ov-series">
              {o.seriesCoverage}
            </h2>
            <p className="note">{o.coverageNote}</p>
            <ul className="bar-list admin-meters">
              {Object.entries(data.coverage.series).map(([k, v]) => (
                <MeterRow key={k} label={o.cover[k] ?? k} value={v} />
              ))}
            </ul>
          </section>

          <section className="admin-last-job" aria-labelledby="ov-job">
            <h2 className="section-title" id="ov-job">
              {o.lastJob}
            </h2>
            {data.lastJob ? <JobProgress job={data.lastJob} showLog={data.lastJob.status !== 'done'} /> : <p className="note">{o.noJob}</p>}
          </section>
        </div>
      )}
    </>
  );
}
