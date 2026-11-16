'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Company, MoodId } from '../engine/types.ts';
import { axisWords, genreLabel, joinWords, t } from '../i18n/index.ts';
import type { RecommendResponse, Understood } from '../server/recommend-service.ts';
import { api, ApiError, isAbort } from './api-client.ts';
import { FilmCard, FilmCardSkeleton } from './FilmCard.tsx';
import { FreeTextInput } from './FreeTextInput.tsx';
import { MoodPicker } from './MoodPicker.tsx';
import { RadioGroup } from './RadioGroup.tsx';

type Query = { kind: 'mood'; moodId: MoodId } | { kind: 'text'; text: string };
type View = { status: 'idle' } | { status: 'loading'; slowModel: boolean } | { status: 'done'; data: RecommendResponse } | { status: 'error'; message: string };

const RUNTIMES = ['any', '90', '100', '120', '150'] as const;
type Runtime = (typeof RUNTIMES)[number];
const COMPANIES: Company[] = ['solo', 'couple', 'kids'];
const DISMISS_KEY = 'cinematch.first-run-dismissed';
const K = 5;

function understoodChips(u: Understood): string[] {
  const chips: string[] = [];
  if (u.seed) chips.push(t.understood.like(u.seed.title));
  if (u.seed?.modifiers.length) chips.push(t.understood.modifiers(joinWords(u.seed.modifiers.map((m) => t.modifiers[m]!))));
  if (u.moodId) chips.push(t.understood.mood(t.moods[u.moodId].label));
  if (u.axes) {
    const words = axisWords(u.axes, 4);
    if (words) chips.push(t.understood.axes(words));
  }
  if (u.genres?.length) chips.push(t.understood.genres(joinWords(u.genres.map(genreLabel))));
  if (u.maxRuntimeMin != null) chips.push(t.understood.runtime(u.maxRuntimeMin));
  chips.push(t.understood.company(t.company[u.company]));
  if (u.includeDocumentaries) chips.push(t.understood.documentaries);
  if (u.lesserKnown) chips.push(t.understood.lesserKnown);
  return chips;
}

const readDismissed = () => {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
};

/** Tonight's picks: mood buttons, free text, runtime limit and company, then five cards. */
export function Tonight() {
  const [runtime, setRuntime] = useState<Runtime>('any');
  const [company, setCompany] = useState<Company>('solo');
  const [query, setQuery] = useState<Query | null>(null);
  const [view, setView] = useState<View>({ status: 'idle' });
  const [marked, setMarked] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(true);
  const modelReady = useRef(false);
  const inFlight = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setDismissed(readDismissed());
    api<{ marked: number }>('/api/v1/profile')
      .then((p) => setMarked(p.marked))
      .catch(() => setMarked(null));
    // Asking for health also starts loading the language model on the server.
    api<{ model: string }>('/api/v1/health')
      .then((h) => (modelReady.current = h.model === 'ready'))
      .catch(() => {});
  }, []);

  const run = useCallback(
    async (q: Query, rt: Runtime, co: Company) => {
      inFlight.current?.abort();
      const ctrl = new AbortController();
      inFlight.current = ctrl;
      setView({ status: 'loading', slowModel: q.kind === 'text' && !modelReady.current });
      const body = { ...(q.kind === 'mood' ? { moodId: q.moodId } : { text: q.text }), company: co, k: K, ...(rt !== 'any' ? { maxRuntimeMin: Number(rt) } : {}) };
      try {
        const data = await api<RecommendResponse>('/api/v1/recommend', { method: 'POST', body, signal: ctrl.signal });
        if (q.kind === 'text') modelReady.current = true;
        setView({ status: 'done', data });
      } catch (err) {
        if (isAbort(err)) return;
        setView({ status: 'error', message: err instanceof ApiError ? err.message : t.errors.generic });
      }
    },
    [],
  );

  const ask = (q: Query) => {
    setQuery(q);
    void run(q, runtime, company);
    // On a phone the results sit below the controls.
    if (window.matchMedia('(max-width: 999px)').matches) requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const changeRuntime = (v: Runtime) => {
    setRuntime(v);
    if (query) void run(query, v, company);
  };
  const changeCompany = (v: Company) => {
    setCompany(v);
    if (query) void run(query, runtime, v);
  };
  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Private mode: the banner comes back next visit.
    }
  };

  return (
    <>
      <section className="hero" aria-labelledby="tonight-title">
        <p className="eyebrow">{t.app.tagline}</p>
        <h1 className="page-title" id="tonight-title">
          {t.tonight.title}
        </h1>
        <p className="lead">{t.tonight.lead}</p>
        {marked === 0 && !dismissed && (
          <div className="banner" role="region" aria-labelledby="first-run-title" data-testid="first-run">
            <div>
              <h2 className="banner-title" id="first-run-title">
                {t.tonight.firstRunTitle}
              </h2>
              <p>{t.tonight.firstRunBody}</p>
            </div>
            <div className="banner-actions">
              <Link className="button" href="/onboarding">
                {t.tonight.firstRunAction}
              </Link>
              <button type="button" className="button button-ghost" onClick={dismiss}>
                {t.tonight.firstRunLater}
              </button>
            </div>
          </div>
        )}
        {marked != null && marked > 0 && (
          <p className="taste-note">
            {t.tonight.tasteNote(marked)} <Link href="/onboarding">{t.tonight.tasteEdit}</Link>
          </p>
        )}
      </section>

      <div className="tonight">
        <div className="controls panel">
          <MoodPicker value={query?.kind === 'mood' ? query.moodId : null} onPick={(moodId) => ask({ kind: 'mood', moodId })} />
          <FreeTextInput onSubmit={(text) => ask({ kind: 'text', text })} />
          <RadioGroup legend={t.runtime.legend} value={runtime} onChange={changeRuntime} options={RUNTIMES.map((r) => ({ value: r, label: r === 'any' ? t.runtime.any : t.runtime.upTo(Number(r)) }))} />
          <RadioGroup legend={t.company.legend} value={company} onChange={changeCompany} options={COMPANIES.map((c) => ({ value: c, label: t.company[c] }))} />
        </div>

        <section className="results" aria-labelledby="results-title" aria-busy={view.status === 'loading'}>
          <div className="results-head">
            <h2 className="section-title" id="results-title" ref={resultsRef} tabIndex={-1}>
              {t.tonight.resultsTitle}
            </h2>
            {view.status === 'done' && (
              <ul className="chips" aria-label={t.tonight.understood}>
                <li className="chips-label" aria-hidden="true">
                  {t.tonight.understood}
                </li>
                {understoodChips(view.data.understood).map((c) => (
                  <li className="chip" key={c}>
                    {c}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div aria-live="polite">
            <Results view={view} onRetry={() => query && void run(query, runtime, company)} />
          </div>
        </section>
      </div>
    </>
  );
}

function Results({ view, onRetry }: { view: View; onRetry(): void }) {
  switch (view.status) {
    case 'idle':
      return (
        <div className="state">
          <p>{t.tonight.idle}</p>
        </div>
      );
    case 'loading':
      return (
        <div className="results" data-testid="loading">
          <p className="note">{view.slowModel ? t.tonight.loadingModel : t.tonight.loading}</p>
          <ul className="card-list">
            {Array.from({ length: K }, (_, i) => (
              <li key={i}>
                <FilmCardSkeleton />
              </li>
            ))}
          </ul>
        </div>
      );
    case 'error':
      return (
        <div className="state state-error" role="alert">
          <h3 className="state-title">{t.tonight.errorTitle}</h3>
          <p>{view.message}</p>
          <button type="button" className="button button-ghost" onClick={onRetry}>
            {t.tonight.retry}
          </button>
        </div>
      );
    case 'done': {
      const { items } = view.data;
      if (items.length === 0)
        return (
          <div className="state" data-testid="empty">
            <p>{t.tonight.empty}</p>
          </div>
        );
      return (
        <div className="results">
          {items.length < K && <p className="note">{t.tonight.fewer(items.length)}</p>}
          <ol className="card-list" aria-label={t.tonight.resultsTitle}>
            {items.map((item, i) => (
              <li key={item.film.id}>
                <FilmCard film={item.film} reasons={item.reasons} index={i} />
              </li>
            ))}
          </ol>
        </div>
      );
    }
  }
}
