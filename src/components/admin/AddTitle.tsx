'use client';

import { CircleAlert, CircleCheck, ExternalLink, Link2, Plus, Search, SearchX, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { genreLabel, t } from '../../i18n/index.ts';
import type { TitlePreview } from '../../server/admin/add-title.ts';
import { admin, errorMessage, query } from './admin-client.ts';
import { classifyAddInput, inputSource } from './add-title-input.ts';
import { refreshJob, useAdminData, useCurrentJob, useDebounced, type JobView } from './hooks.ts';
import { JobProgress } from './JobProgress.tsx';
import { AdminHeader, EmptyState, ErrorState, LoadingState, Pill } from './ui.tsx';

const ta = t.admin.add;
type Hit = { id: string; label: string; description: string | null };

const titlesLink = (title: string, kind: string, id: string) => `/admin/titles${query({ q: title, open: `${kind}:${id}` })}`;

function Fact({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (value == null || value === '') return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function PreviewCard({ p, busy, error, onAdd }: { p: TitlePreview; busy: boolean; error: string | null; onAdd(): void }) {
  const stored = p.warnings.includes('already_in_catalog') && (p.kind === 'film' || p.kind === 'series');
  return (
    <section className="panel admin-preview" aria-labelledby="add-preview-title">
      <div className="admin-preview-head">
        <h2 id="add-preview-title">{p.title ?? p.id}</h2>
        <Pill tone={p.kind === 'film' || p.kind === 'series' ? 'ok' : 'danger'}>{ta.kinds[p.kind]}</Pill>
      </div>
      {p.description && <p className="note">{p.description}</p>}
      <dl className="admin-dl">
        <Fact label={ta.year} value={p.year} />
        <Fact label={ta.runtime} value={p.runtimeMin ? t.admin.minutes(p.runtimeMin) : null} />
        <Fact label={ta.seasons} value={p.seasons} />
        <Fact label={ta.episodes} value={p.episodes} />
        <Fact label={ta.episodeRuntime} value={p.episodeRuntimeMin ? t.admin.minutes(p.episodeRuntimeMin) : null} />
        <Fact label={ta.genres} value={p.genres.map(genreLabel).join(', ')} />
        <Fact label={ta.people} value={p.people.slice(0, 8).join(', ')} />
        {p.kind === 'other' && <Fact label={ta.classes} value={p.classLabels.join(', ')} />}
      </dl>
      {p.article && (
        <p>
          <a href={p.article} target="_blank" rel="noreferrer" className="tap-link">
            <ExternalLink className="icon" aria-hidden="true" /> {ta.article}
          </a>
        </p>
      )}
      {p.warnings.length > 0 && (
        <ul className="admin-warnings">
          {p.warnings.map((w) => (
            <li key={w} data-blocking={w !== 'runtime_outside_window'}>
              <TriangleAlert className="icon" aria-hidden="true" />
              <span>{ta.warnings[w] ?? w}</span>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="note note-error" role="alert">
          {error}
        </p>
      )}
      <div className="banner-actions">
        {p.addable && (
          <button type="button" className="button" onClick={onAdd} disabled={busy}>
            <Plus className="icon" aria-hidden="true" />
            {busy ? ta.adding : ta.submit}
          </button>
        )}
        {stored && (
          <Link className="button button-ghost button-small" href={titlesLink(p.title ?? '', p.kind, p.id)}>
            {ta.viewExisting}
          </Link>
        )}
      </div>
    </section>
  );
}

function Result({ job, onAgain }: { job: JobView; onAgain(): void }) {
  const r = (job.result ?? {}) as { kind?: string; id?: string; title?: string; embedded?: boolean | null };
  if (job.status === 'running') return <JobProgress job={job} />;
  const ok = job.status === 'done';
  return (
    <section className="admin-result">
      <div className={ok ? 'state' : 'state state-error'} role="status">
        {ok ? <CircleCheck className="state-icon" aria-hidden="true" /> : <CircleAlert className="state-icon" aria-hidden="true" />}
        <h2 className="state-title">{ok ? ta.doneTitle(r.title ?? '') : ta.failedTitle}</h2>
        <p>{ok ? (r.embedded === false ? ta.doneNoModel : ta.doneText) : job.error}</p>
        <div className="banner-actions">
          {ok && r.kind && r.id && (
            <Link className="button button-small" href={titlesLink(r.title ?? '', r.kind, r.id)}>
              {ta.openTitle}
            </Link>
          )}
          <button type="button" className="button button-ghost button-small" onClick={onAgain}>
            {ta.another}
          </button>
        </div>
      </div>
      <JobProgress job={job} showResult={false} />
    </section>
  );
}

/** Add title: one field for a name, a Q-id or an English Wikipedia link; a preview; the add job and its result. */
export function AddTitle() {
  const fieldId = useId();
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const input = classifyAddInput(useDebounced(text, 400));
  const lookupPath = input.kind === 'name' ? `/titles/lookup${query({ q: input.q })}` : input.kind === 'url' && input.english ? `/titles/lookup${query({ url: input.url })}` : null;
  const lookup = useAdminData<{ results: Hit[] }>(lookupPath);
  const hits = lookupPath ? (lookup.data?.results ?? null) : null;
  // A Q-id previews at once; a link previews the item it resolves to.
  const qid = input.kind === 'qid' ? input.qid : input.kind === 'url' && hits?.length === 1 ? hits[0]!.id : picked;
  const preview = useAdminData<TitlePreview>(qid ? `/titles/preview${query({ qid })}` : null);
  const job = useCurrentJob();
  const ours = job && job.id === jobId ? job : null;

  useEffect(() => setPicked(null), [text]);

  const add = async () => {
    if (!qid) return;
    setStarting(true);
    setAddError(null);
    try {
      const { job: started } = await admin.post<{ job: JobView }>('/titles', { qid, input: inputSource(input) });
      setJobId(started.id);
      refreshJob();
    } catch (err) {
      setAddError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  };
  const again = () => {
    setJobId(null);
    setText('');
  };

  return (
    <>
      <AdminHeader title={ta.title} lead={ta.lead} />
      <div className="admin-add">
        {jobId ? (
          ours ? (
            <Result job={ours} onAgain={again} />
          ) : (
            <LoadingState label={ta.adding} />
          )
        ) : (
          <>
            <div className="admin-field">
              <label className="field-label" htmlFor={fieldId}>
                {ta.label}
              </label>
              <div className="admin-search">
                {input.kind === 'url' ? <Link2 className="icon" aria-hidden="true" /> : <Search className="icon" aria-hidden="true" />}
                <input id={fieldId} type="search" className="search-input" placeholder={ta.placeholder} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" spellCheck={false} />
              </div>
              {input.kind === 'url' && !input.english && <p className="help note-error">{ta.notWikipedia}</p>}
            </div>

            {lookupPath &&
              (lookup.error ? (
                <ErrorState error={lookup.error} onRetry={lookup.reload} />
              ) : lookup.loading || !hits ? (
                <LoadingState label={ta.searching} />
              ) : hits.length === 0 ? (
                <EmptyState Icon={SearchX} title={input.kind === 'url' ? ta.noArticle : ta.noResults} />
              ) : (
                input.kind === 'name' && (
                  <section aria-label={ta.results}>
                    <ul className="admin-hits">
                      {hits.map((h) => (
                        <li key={h.id}>
                          <button type="button" className="admin-hit" aria-pressed={picked === h.id} onClick={() => setPicked(h.id)}>
                            <span>
                              <strong>{h.label}</strong>
                              {h.description && <small>{h.description}</small>}
                            </span>
                            <span className="note">{h.id}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              ))}

            {qid &&
              (preview.error ? (
                <ErrorState error={preview.error} onRetry={preview.reload} />
              ) : !preview.data || preview.loading ? (
                <LoadingState label={ta.loadingPreview} />
              ) : (
                <PreviewCard p={preview.data} busy={starting} error={addError} onAdd={add} />
              ))}
          </>
        )}
      </div>
    </>
  );
}
