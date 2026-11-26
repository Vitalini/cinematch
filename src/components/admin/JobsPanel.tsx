'use client';

import { ListTodo } from 'lucide-react';
import { useEffect, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { Toast, toastOf, type ToastMessage } from '../Toast.tsx';
import { admin, errorMessage } from './admin-client.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { DataTable, type Column } from './DataTable.tsx';
import { refreshJob, useAdminData, useCurrentJob, type JobView } from './hooks.ts';
import { growCount } from './job-format.ts';
import { JobProgress } from './JobProgress.tsx';
import { AdminHeader, EmptyState, ErrorState, Field, JobStatusPill, LoadingState, Pill, Switch } from './ui.tsx';

const j = t.admin.jobs;
type Kind = keyof typeof j.kinds;
interface JobsData {
  kinds: { kind: string; needsModel: boolean; network: boolean; changesCatalog: boolean }[];
  jobs: JobView[];
}

export function JobsPanel() {
  const { data, error, loading, reload } = useAdminData<JobsData>('/jobs');
  const current = useCurrentJob();
  const [restore, setRestore] = useState<JobView | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [selected, setSelected] = useState<JobView | null>(null);
  const [backupFirst, setBackupFirst] = useState(true);
  const [n, setN] = useState('100');
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const blocked = busy || pending != null || current?.status === 'running' || !!data?.jobs.some((job) => job.status === 'running' && job.id !== current?.id);
  useEffect(() => {
    if (current?.id === pending) setPending(null);
    if (current && current.id === selected?.id) setSelected(current);
  }, [current, pending, selected?.id]);
  useEffect(() => { reload(); }, [current?.id, current?.status, reload]);
  const start = async (kind: string, params: unknown) => {
    if (blocked) return;
    setBusy(true);
    setRestoreError(null);
    try {
      const { job } = await admin.post<{ job: JobView }>('/jobs', { kind, params });
      setRestore(null);
      setPending(job.id);
      setSelected(job);
      refreshJob();
      reload();
      setToast(toastOf({ text: j.started }));
    } catch (err) {
      setRestoreError(errorMessage(err));
      setToast(toastOf({ text: errorMessage(err), tone: 'error' }));
      refreshJob();
    } finally { setBusy(false); }
  };
  const columns: Column<JobView>[] = [
    { key: 'name', label: j.name, render: (job) => job.label },
    { key: 'status', label: j.status, render: (job) => <JobStatusPill status={job.id === current?.id ? current.status : job.status} /> },
    { key: 'created', label: t.admin.job.started, render: (job) => new Date(job.createdAt).toLocaleString('en') },
    { key: 'actions', label: j.actions, render: (job) => <div className="admin-actions">
      <button className="button button-ghost button-small" onClick={() => setSelected(job)}>{t.admin.job.details}</button>
      {(job.status === 'failed' || job.status === 'interrupted') && <button className="button button-small" disabled={blocked} onClick={() => { if (job.kind === 'restore') { setRestoreError(null); setRestore(job); } else void start(job.kind, job.params); }}>{j.again}</button>}
    </div> },
  ];
  const restoreName = restore?.params && typeof restore.params === 'object' && 'name' in restore.params ? String(restore.params.name) : '';
  const shown = current?.status === 'running' ? current : selected ? (selected.id === current?.id ? current : selected) : current;
  return <div className="admin-management">
    <AdminHeader title={j.title} lead={j.lead} />
    <Switch checked={backupFirst} onChange={setBackupFirst} label={j.backupFirst} help={j.backupHelp} disabled={blocked} />
    <div className="admin-job-cards">
      {(Object.keys(j.kinds) as Kind[]).map((kind) => {
        const meta = data?.kinds.find((k) => k.kind === kind);
        return <section className="panel admin-job-card" key={kind}>
          <h2 className="section-title">{j.kinds[kind].label}</h2>
          <p>{j.kinds[kind].text}</p>
          <div className="admin-badges">
            {meta?.network && <Pill>{j.network}</Pill>}
            {meta?.needsModel && <Pill>{j.model}</Pill>}
            {meta?.changesCatalog && <Pill tone="accent">{j.changes}</Pill>}
          </div>
          {kind === 'grow' && <Field label={j.grow} help={j.growHelp} error={growCount(n) == null ? j.growHelp : null}>{(id) => <input id={id} className="text-input" type="number" min={1} max={2000} step={1} value={n} disabled={blocked} onChange={(e) => setN(e.target.value)} />}</Field>}
          <button className="button" disabled={blocked || !meta || (kind === 'grow' && growCount(n) == null)} onClick={() => void start(kind, { backupFirst, ...(kind === 'grow' ? { n: growCount(n) } : {}) })}>{j.start}</button>
        </section>;
      })}
    </div>
    {shown && <JobProgress key={shown.id} job={shown} />}
    <h2 className="section-title">{j.history}</h2>
    {error ? <ErrorState error={error} onRetry={reload} /> : !data ? loading && <LoadingState /> : data.jobs.length ? <DataTable caption={j.history} columns={columns} rows={data.jobs} rowKey={(job) => job.id} busy={loading} /> : <EmptyState Icon={ListTodo} title={j.empty} />}
    <ConfirmDialog open={!!restore} title={t.admin.backups.restore} text={t.admin.backups.restoreText(restoreName)} confirmLabel={j.again} requireText={restoreName} busy={blocked} error={restoreError} onCancel={() => setRestore(null)} onConfirm={() => { if (restore) void start(restore.kind, restore.params); }} />
    <Toast message={toast} onClose={() => setToast(null)} />
  </div>;
}
