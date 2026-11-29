'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Company, MoodId } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import { api } from './api-client.ts';
import { FreeTextInput } from './FreeTextInput.tsx';
import { MoodPicker } from './MoodPicker.tsx';
import { PickList, PICKS_K } from './PickList.tsx';
import { RadioGroup } from './RadioGroup.tsx';
import { UnderstoodChips } from './UnderstoodChips.tsx';
import { usePicks } from './usePicks.ts';
import { dismissFirstRun, parseSummary, rememberSummary, storedSummary, TASTE_NOTE_SCRIPT, type Summary } from './visitor.ts';

type Query = { kind: 'mood'; moodId: MoodId } | { kind: 'text'; text: string };

const RUNTIMES = ['any', '90', '100', '120', '150'] as const;
type Runtime = (typeof RUNTIMES)[number];
const COMPANIES: Company[] = ['solo', 'couple', 'kids'];
const noSubscribe = () => () => {};

/** Tonight's picks: mood buttons, free text, runtime limit and company, then five cards. */
export function Tonight() {
  const [runtime, setRuntime] = useState<Runtime>('any');
  const [company, setCompany] = useState<Company>('solo');
  const [query, setQuery] = useState<Query | null>(null);
  const { view, run: request, refresh } = usePicks();
  const [live, setLive] = useState<Summary | null>(null);
  // Until the profile answers, the text follows the summary the head script decided from.
  const stored = useSyncExternalStore(noSubscribe, storedSummary, () => null);
  // The note script exists only in the server HTML, for the first paint. React never runs a script
  // it renders on the client (a client-side navigation to this page), and logs an error for one.
  const serverHtml = useSyncExternalStore(noSubscribe, () => false, () => true);
  const tasteFilms = (live ?? parseSummary(stored))?.tasteFilms ?? 0;
  const modelReady = useRef(false);
  const resultsRef = useRef<HTMLHeadingElement>(null);

  const loadSummary = () => {
    api<{ marked: number; tasteFilms: number }>('/api/v1/profile')
      .then((p) => {
        const next = { marked: p.marked, tasteFilms: p.tasteFilms };
        setLive(next);
        rememberSummary(next);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadSummary();
    // Asking for health also starts loading the language model on the server.
    api<{ model: string }>('/api/v1/health')
      .then((h) => {
        modelReady.current = h.model === 'ready';
      })
      .catch(() => {});
  }, []);

  /** Reactions change the taste profile, so the "tuned by" count reloads after each refresh. */
  const refreshAll = async () => {
    const ok = await refresh();
    loadSummary();
    return ok;
  };

  const run = async (q: Query, rt: Runtime, co: Company) => {
    const body = { ...(q.kind === 'mood' ? { moodId: q.moodId } : { text: q.text }), company: co, k: PICKS_K, ...(rt !== 'any' ? { maxRuntimeMin: Number(rt) } : {}) };
    const ok = await request(body, { slowModel: q.kind === 'text' && !modelReady.current });
    if (ok && q.kind === 'text') modelReady.current = true;
  };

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

  return (
    <>
      <section className="hero" aria-labelledby="tonight-title">
        <p className="eyebrow">{t.app.tagline}</p>
        <h1 className="page-title" id="tonight-title">
          {t.tonight.title}
        </h1>
        <p className="lead">{t.tonight.lead}</p>
        {/* Both blocks are always rendered; `data-visitor` on <html> shows at most one (screens.css). */}
        <div className="banner first-run" role="region" aria-labelledby="first-run-title" data-testid="first-run">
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
            <button type="button" className="button button-ghost" onClick={dismissFirstRun}>
              {t.tonight.firstRunLater}
            </button>
          </div>
        </div>
        <div className="taste" data-testid="taste">
          <p className="taste-note">
            <span suppressHydrationWarning>{tasteFilms > 0 ? t.tonight.tasteNote(tasteFilms) : ''}</span>
            {serverHtml && <script dangerouslySetInnerHTML={{ __html: TASTE_NOTE_SCRIPT }} />}{' '}
            <Link className="tap-link" href="/onboarding">
              {t.tonight.tasteEdit}
            </Link>
          </p>
          <p className="help" data-testid="taste-neutral">
            {t.tonight.tasteNeutral}
          </p>
        </div>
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
            {view.status === 'done' && <UnderstoodChips understood={view.data.understood} />}
          </div>
          <PickList view={view} idle={t.tonight.idle} onRefresh={refreshAll} onRated={setLive} />
        </section>
      </div>
    </>
  );
}
