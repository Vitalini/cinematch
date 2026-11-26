'use client';

import { LoaderCircle, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { admin, errorMessage } from './admin-client.ts';
import { refreshJob, type JobView } from './hooks.ts';
import { estimateRemaining, formatDuration, progressPercent } from './job-format.ts';
import { JobStatusPill, Switch } from './ui.tsx';

const when = (iso: string) => new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });

/** The plain values of a job result, as label and text. */
const resultEntries = (result: unknown): Array<[string, string]> =>
  result && typeof result === 'object'
    ? Object.entries(result).flatMap(([k, v]) => (v == null || typeof v === 'object' ? [] : [[k.replace(/([A-Z])/g, ' $1').toLowerCase(), String(v)] as [string, string]]))
    : [];

const share = (job: JobView) => job.progress ? progressPercent(job.progress.done, job.progress.total) : null;

function Bar({ job }: { job: JobView }) {
  const s = share(job);
  return (
    <div className="progress-bar admin-progress" role="progressbar" aria-label={job.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={s == null ? undefined : Math.round(s)}>
      <span className={s == null ? 'admin-progress-indeterminate' : undefined} style={s == null ? undefined : { width: `${s}%` }} />
    </div>
  );
}

/** The slim strip on every admin screen while a job runs. */
export function JobBanner({ job }: { job: JobView | null }) {
  if (job?.status !== 'running') return null;
  return (
    <div className="admin-job-banner" role="status" aria-live="polite">
      <LoaderCircle className="icon admin-spin" aria-hidden="true" />
      <p>
        <strong>{t.admin.job.running(job.label)}</strong>
        {job.progress && <span className="note"> · {t.admin.job.phase(job.progress.phase, job.progress.done, job.progress.total)}</span>}
      </p>
      <Bar job={job} />
    </div>
  );
}

/** One job in full: status, progress, the log tail (kept scrolled to the end) and, while it runs, cancel. */
export function JobProgress({ job, showLog = true, showResult = true }: { job: JobView; showLog?: boolean; showResult?: boolean }) {
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setCancelling(false);
    setError(null);
  }, [job.id]);
  useEffect(() => {
    if (job.status !== 'running') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [job.status]);
  const elapsed = Math.max(0, (job.finishedAt ? Date.parse(job.finishedAt) : now) - Date.parse(job.startedAt ?? job.createdAt));
  const remaining = job.progress ? estimateRemaining(elapsed, job.progress.done, job.progress.total) : null;
  const log = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (follow && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [job.log, follow]);
  const cancel = async () => {
    setCancelling(true);
    setError(null);
    try {
      await admin.post(`/jobs/${job.id}/cancel`);
      refreshJob();
    } catch (err) {
      setError(errorMessage(err));
      setCancelling(false);
    }
  };
  return (
    <section className="admin-job panel" aria-label={job.label}>
      <div className="admin-job-head">
        <h3>{job.label}</h3>
        <JobStatusPill status={job.status} />
      </div>
      <p className="note">{t.admin.job.elapsed}: {formatDuration(elapsed)}</p>
      {job.status === 'running' && remaining != null && <p className="note">{t.admin.job.eta}: {formatDuration(remaining)}</p>}
      {job.status === 'running' && (
        <div className="progress">
          {job.progress && <p className="progress-text">{t.admin.job.phase(job.progress.phase, job.progress.done, job.progress.total)}</p>}
          <Bar job={job} />
        </div>
      )}
      {job.status !== 'running' && showResult && (
        <dl className="admin-job-result">
          {job.finishedAt && (
            <div>
              <dt>{t.admin.job.finished}</dt>
              <dd>{when(job.finishedAt)}</dd>
            </div>
          )}
          {resultEntries(job.result).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {job.error && <p className="note note-error">{job.error}</p>}
      {showLog && (
        <div className="admin-log-wrap">
          <p className="field-label">{t.admin.job.log}</p>
          <Switch checked={follow} onChange={setFollow} label={t.admin.job.follow} />
          <pre className="admin-log" ref={log} tabIndex={0}>
            {job.log.length ? job.log.join('\n') : t.admin.job.noLog}
          </pre>
        </div>
      )}
      {job.status === 'running' && (
        <div className="banner-actions">
          <button type="button" className="button button-ghost button-small" onClick={cancel} disabled={cancelling}>
            <Square className="icon" aria-hidden="true" />
            {cancelling ? t.admin.job.cancelling : t.admin.job.cancel}
          </button>
        </div>
      )}
      {error && <p className="help note-error">{error}</p>}
    </section>
  );
}
