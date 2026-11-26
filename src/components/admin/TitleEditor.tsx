'use client';

import { Check, Minus, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { GENRE_BUCKETS } from '../../data/wikidata/genres.ts';
import { genreLabel, t } from '../../i18n/index.ts';
import type { TitleDetail } from '../../server/admin/titles.ts';
import { Toast, toastOf, type ToastMessage } from '../Toast.tsx';
import { admin, errorMessage } from './admin-client.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { useAdminData } from './hooks.ts';
import { ErrorState, Field, LoadingState, Pill, Switch } from './ui.tsx';

export type TitleKey = { kind: 'film' | 'series'; id: string };

const te = t.admin.editor;
const AXES = ['tone', 'pace', 'intensity', 'complexity'] as const;
type Axis = (typeof AXES)[number];
type Draft = { title: string; year: string; runtimeMin: string; genres: string[] } & Record<Axis, number | null>;
type FieldName = 'title' | 'year' | 'runtimeMin' | 'genres' | Axis;

const draftOf = (d: TitleDetail): Draft => ({
  title: d.effective.title,
  year: d.effective.year?.toString() ?? '',
  runtimeMin: d.effective.runtimeMin?.toString() ?? '',
  genres: [...d.effective.genres],
  tone: d.effective.tone ?? null,
  pace: d.effective.pace ?? null,
  intensity: d.effective.intensity ?? null,
  complexity: d.effective.complexity ?? null,
});

const num = (s: string) => (s.trim() === '' ? null : Number(s));

/** The fields whose draft differs from what the app shows, as a PATCH body. */
function changes(d: TitleDetail, draft: Draft): Record<string, unknown> {
  const before = draftOf(d);
  const out: Record<string, unknown> = {};
  if (draft.title.trim() !== before.title) out.title = draft.title.trim();
  if (draft.year !== before.year) out.year = num(draft.year);
  if (draft.runtimeMin !== before.runtimeMin) out.runtimeMin = num(draft.runtimeMin);
  if (draft.genres.join() !== before.genres.join()) out.genres = draft.genres;
  for (const a of AXES) if (draft[a] !== before[a]) out[a] = draft[a];
  return out;
}

const shown = (field: FieldName, v: unknown) =>
  v == null ? t.admin.none : field === 'genres' ? (v as string[]).map(genreLabel).join(', ') : field === 'runtimeMin' ? t.admin.minutes(v as number) : String(v);

/** The side panel (a full-screen sheet on smaller screens) that edits, hides and deletes one title. */
export function TitleEditor({ titleKey, onClose, onChanged }: { titleKey: TitleKey; onClose(): void; onChanged(): void }) {
  const path = `/titles/${titleKey.kind}/${titleKey.id}`;
  const detail = useAdminData<TitleDetail>(path);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  /** The switch follows the tap at once; it settles on the server's answer (or goes back on an error). */
  const [hiding, setHiding] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const d = detail.data;

  useEffect(() => {
    if (d) setDraft(draftOf(d));
  }, [d]);
  useEffect(() => heading.current?.focus(), [d?.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !confirm && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [confirm, onClose]);

  const patch = async (body: Record<string, unknown>, message = t.admin.saved) => {
    setBusy(true);
    setError(null);
    try {
      detail.setData(await admin.patch<TitleDetail>(path, body));
      setToast(toastOf({ text: message }));
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setDeleteError(null);
    try {
      await admin.del(path);
      setConfirm(false);
      onChanged();
      onClose();
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const film = titleKey.kind === 'film';
  const pending = d && draft ? changes(d, draft) : {};
  const dirty = Object.keys(pending).length > 0;
  const overridden = (f: FieldName) => d?.override != null && d.override[f] != null;
  const marker = (field: FieldName) =>
    d && overridden(field) ? (
      <span className="admin-override">
        <Pill tone="accent">{te.overridden}</Pill>
        <span className="note">{te.source(shown(field, d.source[field]))}</span>
        <button type="button" className="link-button" onClick={() => patch({ [field]: null })} disabled={busy}>
          {te.reset}
        </button>
      </span>
    ) : null;

  return (
    <aside className="admin-editor" aria-labelledby="title-editor-heading">
      <div className="admin-editor-head">
        <div>
          <p className="eyebrow">{te.title}</p>
          <h2 id="title-editor-heading" ref={heading} tabIndex={-1}>
            {d?.effective.title ?? titleKey.id}
          </h2>
          {d && (
            <p className="note">
              {film ? t.admin.titles.film : t.admin.titles.seriesKind} ·{' '}
              <a className="tap-link" href={`https://www.wikidata.org/wiki/${d.id}`} target="_blank" rel="noreferrer">
                {d.id}
              </a>
            </p>
          )}
        </div>
        <button type="button" className="admin-icon-button" onClick={onClose} aria-label={t.admin.close}>
          <X className="icon" aria-hidden="true" />
        </button>
      </div>

      {detail.error ? (
        <ErrorState error={detail.error} onRetry={detail.reload} />
      ) : !d || !draft ? (
        <LoadingState />
      ) : (
        <form
          className="admin-editor-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty) void patch(pending);
          }}
        >
          <div className="admin-coverage" aria-label={te.coverage}>
            {Object.entries(d.coverage).map(([k, v]) => (
              <Pill key={k} tone={v ? 'ok' : 'quiet'}>
                {v ? <Check className="icon" aria-hidden="true" /> : <Minus className="icon" aria-hidden="true" />}
                {t.admin.overview.cover[k] ?? k}
              </Pill>
            ))}
            {d.added && <Pill tone="ok">{te.added}</Pill>}
          </div>
          <p className="note">{te.marks(d.marks)}</p>
          {d.golden.length > 0 && <p className="note">{te.golden(d.golden.join(', '))}</p>}

          <section className="admin-section">
            <h3>{te.facts}</h3>
            <Field label={te.name} aside={marker('title')}>
              {(id) => <input id={id} className="text-input" value={draft.title} maxLength={300} required onChange={(e) => setDraft({ ...draft, title: e.target.value })} />}
            </Field>
            <div className="admin-fields-2">
              <Field label={film ? te.year : te.startYear} aside={marker('year')}>
                {(id) => <input id={id} className="text-input" type="number" inputMode="numeric" min={1888} value={draft.year} onChange={(e) => setDraft({ ...draft, year: e.target.value })} />}
              </Field>
              <Field label={film ? te.runtime : te.episodeRuntime} aside={marker('runtimeMin')}>
                {(id) => <input id={id} className="text-input" type="number" inputMode="numeric" min={1} max={1000} value={draft.runtimeMin} onChange={(e) => setDraft({ ...draft, runtimeMin: e.target.value })} />}
              </Field>
            </div>
            <div className="admin-field">
              <div className="admin-field-head">
                <span className="field-label" id="genres-label">
                  {te.genres}
                </span>
                {marker('genres')}
              </div>
              <div className="admin-genres" role="group" aria-labelledby="genres-label">
                {GENRE_BUCKETS.map((g) => {
                  const on = draft.genres.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      className="admin-chip"
                      aria-pressed={on}
                      // At least one genre stays selected.
                      disabled={on && draft.genres.length === 1}
                      onClick={() => setDraft({ ...draft, genres: on ? draft.genres.filter((x) => x !== g) : [...draft.genres, g] })}
                    >
                      {genreLabel(g)}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {film && (
            <section className="admin-section">
              <h3>{te.axes}</h3>
              {d.source.tone == null ? (
                <p className="note">{te.noAxes}</p>
              ) : (
                <>
                  <p className="help">{te.axesHelp}</p>
                  {AXES.map((a) => (
                    <Field key={a} label={te.axisNames[a]!} aside={marker(a)}>
                      {(id) => (
                        <div className="admin-axis">
                          <input id={id} type="range" min={1} max={5} step={1} value={draft[a] ?? 3} aria-valuetext={`${draft[a]} of 5`} onChange={(e) => setDraft({ ...draft, [a]: Number(e.target.value) })} />
                          <div className="admin-axis-ends">
                            <span>{te.axisEnds[a]![0]}</span>
                            <span className="admin-axis-value">{draft[a]}</span>
                            <span>{te.axisEnds[a]![1]}</span>
                          </div>
                        </div>
                      )}
                    </Field>
                  ))}
                </>
              )}
            </section>
          )}

          <section className="admin-section">
            <Switch checked={hiding ?? d.effective.hidden} onChange={(hidden) => { setHiding(hidden); void patch({ hidden }).finally(() => setHiding(null)); }} label={te.hide} help={te.hideHelp} disabled={busy} />
          </section>

          <section className="admin-section">
            {d.golden.length > 0 ? (
              <p className="note">{te.goldenDelete}</p>
            ) : (
              <div>
                <button type="button" className="button button-ghost button-small" onClick={() => setConfirm(true)} disabled={busy}>
                  <Trash2 className="icon" aria-hidden="true" />
                  {te.delete}
                </button>
              </div>
            )}
            {d.override && (
              <div>
                <button type="button" className="button button-ghost button-small" onClick={() => patch({ reset: true })} disabled={busy}>
                  <RotateCcw className="icon" aria-hidden="true" />
                  {te.resetAll}
                </button>
              </div>
            )}
          </section>

          <div className="admin-editor-actions">
            <span className="note" aria-live="polite">
              {error ? <span className="note-error">{error}</span> : dirty ? te.unsaved : null}
            </span>
            {dirty && (
              <button type="button" className="button button-ghost button-small" onClick={() => setDraft(draftOf(d))} disabled={busy}>
                {t.admin.cancel}
              </button>
            )}
            <button type="submit" className="button button-small" disabled={!dirty || busy}>
              {t.admin.save}
            </button>
          </div>
        </form>
      )}

      {d && (
        <ConfirmDialog
          open={confirm}
          title={te.deleteTitle}
          text={te.deleteText(d.marks)}
          confirmLabel={te.delete}
          requireText={d.effective.title}
          busy={busy}
          error={deleteError}
          onConfirm={remove}
          onCancel={() => setConfirm(false)}
        />
      )}
      <Toast message={toast} onClose={() => setToast(null)} />
    </aside>
  );
}
