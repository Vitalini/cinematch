'use client';

import { Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { t } from '../../i18n/index.ts';
import type { AgeBand } from '../../server/admin/profiles.ts';
import { inProfileLock, mayBeStored } from '../api-client.ts';
import { forgetProfile } from '../forget-visit.ts';
import { loadAfresh, takeNote } from '../fresh-page.ts';
import { admin, errorMessage } from './admin-client.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { DataTable, type Column } from './DataTable.tsx';
import { useAdminData } from './hooks.ts';
import { previewMarks } from './marks-import.ts';
import { noteDeletion } from '../visitor.ts';
import { AdminHeader, AdminNotice, EmptyState, ErrorState, Field, LoadingState, type Notice } from './ui.tsx';

const p = t.admin.profiles;
interface Profile {
  id: string; label: string | null; createdAt: string; lastSeenAt: string;
  filmMarks: number; ratings: number; seriesMarks: number; ageBand: AgeBand | null; aboutFilled: boolean;
}
const pathOf = (id: string) => `/profiles/${encodeURIComponent(id)}`;

export function ProfilesTable() {
  const { data, error, loading, reload } = useAdminData<{ profiles: Profile[] }>('/profiles');
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [confirm, setConfirm] = useState<{ profile: Profile; action: 'reset' | 'delete' } | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [target, setTarget] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof previewMarks>>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    const switched = takeNote();
    if (switched) setNotice(switched === 'done' ? { text: p.deviceDone } : { text: switched, tone: 'error' });
  }, []);
  /** Another profile on this device loads the page in full, also after a lost answer. */
  const switchTo = async (id: string) => {
    let note = 'done';
    // Before the request: a save that still waits, here or in another tab, belongs to the profile before.
    const takeBack = noteDeletion();
    try {
      await inProfileLock(() => admin.post(`${pathOf(id)}/device`));
    } catch (err) {
      if (!mayBeStored(err)) {
        takeBack();
        throw err;
      }
      note = errorMessage(err);
    }
    forgetProfile();
    await loadAfresh(undefined, note);
  };
  const mutate = async (run: () => Promise<unknown>, text: string) => {
    setBusy(true); setDialogError(null); setNotice(null);
    try {
      await run(); reload(); setEditing(null); setConfirm(null);
      setNotice({ text });
    } catch (err) {
      const text = errorMessage(err);
      setDialogError(text); setNotice({ text, tone: 'error' });
    } finally { setBusy(false); }
  };
  const readFile = async (file?: File) => {
    setPreview(null); setFileError(null); setSummary(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setFileError(p.invalidFile); return; }
    setReading(true);
    try {
      const next = previewMarks(await file.text());
      setPreview(next);
      if (!next) setFileError(p.invalidFile);
    } catch { setFileError(p.invalidFile); }
    finally { setReading(false); }
  };
  const importFile = () => {
    if (!preview) return;
    void mutate(async () => {
      const result = await admin.post<{ imported: number; skipped: number; unknown: number }>(target ? `${pathOf(target)}/marks` : '/profiles', preview.payload);
      setSummary(p.imported(result.imported, result.skipped, result.unknown));
      setPreview(null);
    }, t.admin.saved);
  };
  const columns: Column<Profile>[] = [
    { key: 'name', label: p.name, render: (row) => editing === row.id ? <form className="admin-inline-form" onSubmit={(e) => { e.preventDefault(); if (label.trim()) void mutate(() => admin.patch(pathOf(row.id), { label: label.trim() }), t.admin.saved); }}>
      <Field label={p.label}>{(id) => <input id={id} className="text-input" value={label} required maxLength={60} disabled={busy} onChange={(e) => setLabel(e.target.value)} />}</Field>
      <div className="admin-actions"><button className="button button-small" disabled={busy || !label.trim()}>{t.admin.save}</button><button type="button" className="button button-ghost button-small" disabled={busy} onClick={() => setEditing(null)}>{t.admin.cancel}</button></div>
    </form> : <span className="admin-row-title">{row.label ? <>{row.label}<small>{row.id}</small></> : row.id}</span> },
    { key: 'created', label: p.created, render: (row) => new Date(row.createdAt).toLocaleString('en') },
    { key: 'lastSeen', label: p.lastSeen, render: (row) => new Date(row.lastSeenAt).toLocaleString('en') },
    { key: 'ageBand', label: p.age, render: (row) => (row.ageBand ? p.ageBands[row.ageBand] : p.noAge) },
    { key: 'about', label: p.about, render: (row) => (row.aboutFilled ? p.aboutFilled : p.aboutEmpty) },
    ...(['filmMarks', 'ratings', 'seriesMarks'] as const).map((key) => ({ key, label: p[key], numeric: true, render: (row: Profile) => t.admin.count(row[key]) })),
    { key: 'actions', label: p.actions, render: (row) => <div className="admin-actions">
      <button className="button button-ghost button-small" disabled={busy} onClick={() => { setEditing(row.id); setLabel(row.label ?? ''); }}>{p.rename}</button>
      <a className="button button-ghost button-small" href={`/api/admin${pathOf(row.id)}/marks`} download>{p.export}</a>
      <button className="button button-ghost button-small" disabled={busy} onClick={() => void mutate(() => switchTo(row.id), p.deviceDone)}>{p.device}</button>
      {(['reset', 'delete'] as const).map((action) => <button key={action} className="button button-ghost button-small" disabled={busy} onClick={() => { setDialogError(null); setConfirm({ profile: row, action }); }}>{p[action]}</button>)}
    </div> },
  ];
  const name = confirm ? confirm.profile.label ?? confirm.profile.id : '';
  const marks = confirm ? confirm.profile.filmMarks + confirm.profile.seriesMarks : 0;
  return <div className="admin-management">
    <AdminHeader title={p.title} lead={p.lead} />
    {error ? <ErrorState error={error} onRetry={reload} /> : !data ? loading && <LoadingState /> : data.profiles.length ? <DataTable caption={p.title} columns={columns} rows={data.profiles} rowKey={(row) => row.id} busy={loading} /> : <EmptyState Icon={Users} title={p.empty} />}
    <section className="panel admin-import">
      <h2 className="section-title">{p.import}</h2>
      <Field label={p.target}>{(id) => <select id={id} className="select" value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}><option value="">{p.newProfile}</option>{data?.profiles.map((row) => <option key={row.id} value={row.id}>{row.label ?? row.id}</option>)}</select>}</Field>
      <Field label={p.file} help={p.fileHelp} error={fileError}>{(id) => <input id={id} type="file" accept="application/json,.json" disabled={busy || reading} onChange={(e) => void readFile(e.target.files?.[0])} />}</Field>
      {reading && <LoadingState />}
      {preview && <><p>{p.preview(preview.films, preview.series, preview.label ?? t.admin.none)}</p><p className="note">{p.previewHelp}</p><button className="button" disabled={busy} onClick={importFile}>{p.import}</button></>}
      {summary && <p role="status">{summary}</p>}
    </section>
    <ConfirmDialog open={!!confirm} title={confirm?.action === 'reset' ? p.reset : p.delete} text={confirm?.action === 'reset' ? p.resetText(name, marks) : p.deleteText(name, marks)} confirmLabel={confirm?.action === 'reset' ? p.reset : p.delete} requireText={name} busy={busy} error={dialogError} onCancel={() => setConfirm(null)} onConfirm={() => {
      if (!confirm) return;
      const { profile, action } = confirm;
      void mutate(async () => { await admin.del(`${pathOf(profile.id)}${action === 'reset' ? '/marks' : ''}`); if (action === 'delete' && target === profile.id) setTarget(''); }, action === 'reset' ? p.resetDone : p.deleted);
    }} />
    <AdminNotice notice={notice} />
  </div>;
}
