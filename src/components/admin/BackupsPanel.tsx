'use client';

import { Archive } from 'lucide-react';
import { useEffect, useState } from 'react';
import { t } from '../../i18n/index.ts';
import type { BackupInfo, PreRestoreFolder } from '../../server/admin/backups.ts';
import { forgetNamedFilms } from '../forget-visit.ts';
import { admin, AdminApiError, errorMessage } from './admin-client.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { DataTable, type Column } from './DataTable.tsx';
import { refreshJob, useAdminData, useCurrentJob, type JobView } from './hooks.ts';
import { JobProgress } from './JobProgress.tsx';
import { AdminHeader, AdminNotice, EmptyState, ErrorState, LoadingState, type Notice } from './ui.tsx';

const b = t.admin.backups;
const pathOf = (name: string) => `/backups/${encodeURIComponent(name)}`;

export function BackupsPanel() {
  const { data, error, loading, reload } = useAdminData<{ backups: BackupInfo[]; preRestore: PreRestoreFolder[] }>('/backups');
  const current = useCurrentJob();
  const [started, setStarted] = useState<JobView | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ name: string; action: 'restore' | 'delete'; kept?: boolean } | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const job = started && started.id !== current?.id && current?.status !== 'running' ? started : current;
  const maintenance = (job?.status === 'running' && job.kind === 'restore') || (error instanceof AdminApiError && error.code === 'maintenance');
  const blocked = busy || job?.status === 'running' || maintenance;
  useEffect(() => {
    if (current?.id === started?.id) setStarted(null);
  }, [current?.id, started?.id]);
  useEffect(() => { reload(); }, [current?.id, current?.status, reload]);
  const mutate = async (path: string, action: 'create' | 'restore' | 'delete') => {
    setBusy(true); setDialogError(null); setNotice(null);
    try {
      if (action === 'delete') await admin.del(path);
      else {
        const result = await admin.post<{ job: JobView }>(path);
        setStarted(result.job);
        // The profile of this browser can come back with another year of birth.
        if (action === 'restore') forgetNamedFilms();
        refreshJob();
      }
      setConfirm(null); reload();
      setNotice({ text: action === 'delete' ? b.deleted : action === 'restore' ? b.restoreStarted : b.started });
    } catch (err) {
      const text = errorMessage(err);
      setDialogError(text); setNotice({ text, tone: 'error' });
      refreshJob();
    } finally { setBusy(false); }
  };
  const ask = (name: string, action: 'restore' | 'delete', kept = false) => { setDialogError(null); setConfirm({ name, action, kept }); };
  const common: Column<PreRestoreFolder>[] = [
    { key: 'name', label: b.name, render: (row) => row.name },
    { key: 'created', label: b.created, render: (row) => new Date(row.createdAt).toLocaleString('en') },
    { key: 'size', label: b.size, numeric: true, render: (row) => t.admin.bytes(row.bytes) },
  ];
  const columns: Column<BackupInfo>[] = [
    ...common,
    { key: 'kind', label: b.kind, render: (row) => b.kinds[row.kind] },
    { key: 'version', label: b.version, render: (row) => row.catalogVersion },
    { key: 'actions', label: b.actions, render: (row) => <div className="admin-actions">
      {!maintenance && <a className="button button-ghost button-small" href={`/api/admin${pathOf(row.name)}`} download>{b.download}</a>}
      <button className="button button-small" disabled={blocked} onClick={() => ask(row.name, 'restore')}>{b.restore}</button>
      <button className="button button-ghost button-small" disabled={blocked} onClick={() => ask(row.name, 'delete')}>{b.delete}</button>
    </div> },
  ];
  const keptColumns: Column<PreRestoreFolder>[] = [...common, { key: 'actions', label: b.actions, render: (row) => <button className="button button-ghost button-small" disabled={blocked} onClick={() => ask(row.name, 'delete', true)}>{b.deleteKept}</button> }];
  const confirmLabel = confirm?.action === 'restore' ? b.restore : confirm?.kept ? b.deleteKept : b.delete;
  return <div className="admin-management">
    <AdminHeader title={b.title} lead={b.lead} actions={<button className="button" disabled={blocked || !data} onClick={() => void mutate('/backups', 'create')}>{b.create}</button>} />
    {maintenance && <LoadingState label={b.waiting} />}
    {job && (job.kind === 'backup' || job.kind === 'restore') && <JobProgress key={job.id} job={job} />}
    {error && !maintenance ? <ErrorState error={error} onRetry={reload} /> : !data ? !maintenance && loading && <LoadingState /> : <>
      {data.backups.length ? <DataTable caption={b.title} columns={columns} rows={data.backups} rowKey={(row) => row.name} busy={loading || maintenance} /> : <EmptyState Icon={Archive} title={b.empty} />}
      <h2 className="section-title">{b.kept}</h2>
      <p className="note">{b.keptHelp}</p>
      {data.preRestore.length ? <DataTable caption={b.kept} columns={keptColumns} rows={data.preRestore} rowKey={(row) => row.name} busy={loading || maintenance} /> : <EmptyState Icon={Archive} title={b.noKept} />}
    </>}
    <ConfirmDialog open={!!confirm} title={confirmLabel} text={confirm?.action === 'restore' ? b.restoreText(confirm.name) : b.deleteText(confirm?.name ?? '')} confirmLabel={confirmLabel} requireText={confirm?.name} busy={busy} error={dialogError} onCancel={() => setConfirm(null)} onConfirm={() => {
      if (confirm && !blocked) void mutate(`${pathOf(confirm.name)}${confirm.action === 'restore' ? '/restore' : ''}`, confirm.action);
    }} />
    <AdminNotice notice={notice} />
  </div>;
}
