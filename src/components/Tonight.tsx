'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Company, MoodId } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import { api } from './api-client.ts';
import { MoodPicker } from './MoodPicker.tsx';
import { PICKS_K } from './pick-chain.ts';
import { PickList, type DidYouMean } from './PickList.tsx';
import { companyField, tonightProfile, withTitle, type Preset } from './tonight-request.ts';
import { FILTERS_TOGGLE, TonightFilters, type Runtime } from './TonightFilters.tsx';
import { UnderstoodChips } from './UnderstoodChips.tsx';
import { usePicks } from './usePicks.ts';
import { dismissFirstRun, parseSummary, storedSummary, TASTE_NOTE_SCRIPT, type Summary } from './visitor.ts';

type Query = { kind: 'mood'; moodId: MoodId } | { kind: 'text'; text: string };

const noSubscribe = () => () => {};

/**
 * Tonight's picks: the mood buttons first, then one row that opens the free text, the runtime limit
 * and the company, then five cards. The About you company answer presets the Watching chip; a chip
 * chosen here lasts until the page is left and is never saved.
 */
export function Tonight() {
  const [runtime, setRuntime] = useState<Runtime>('any');
  /** Null until the preset arrives or the chip is chosen. */
  const [company, setCompany] = useState<Company | null>(null);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [text, setText] = useState('');
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [query, setQuery] = useState<Query | null>(null);
  const { view, run: request, more, restart, refresh, replace, restore } = usePicks();
  const [live, setLive] = useState<Summary | null>(null);
  // Until the profile answers, the text follows the summary the head script decided from.
  const stored = useSyncExternalStore(noSubscribe, storedSummary, () => null);
  // The note script exists only in the server HTML, for the first paint. React never runs a script
  // it renders on the client (a client-side navigation to this page), and logs an error for one.
  const serverHtml = useSyncExternalStore(noSubscribe, () => false, () => true);
  const tasteFilms = (live ?? parseSummary(stored))?.tasteFilms ?? 0;
  const modelReady = useRef(false);
  const resultsRef = useRef<HTMLHeadingElement>(null);

  const loadProfile = () =>
    tonightProfile().then((p) => {
      setLive(p.summary);
      return p.preset;
    });

  useEffect(() => {
    // Only the first answer sets the chip, and only while it is not chosen yet.
    loadProfile()
      .then((p) => {
        setPreset(p);
        setCompany((c) => c ?? p.company);
      })
      .catch(() => {});
    // Asking for health also starts loading the language model on the server.
    api<{ model: string }>('/api/v1/health')
      .then((h) => {
        modelReady.current = h.model === 'ready';
      })
      .catch(() => {});
  }, []);

  const run = async (q: Query, rt: Runtime, co: Company | null) => {
    const body = { ...(q.kind === 'mood' ? { moodId: q.moodId } : { text: q.text }), ...companyField(co, preset?.company ?? null), k: PICKS_K, ...(rt !== 'any' ? { maxRuntimeMin: Number(rt) } : {}) };
    const ok = await request(body, { slowModel: q.kind === 'text' && !modelReady.current });
    if (ok && q.kind === 'text') modelReady.current = true;
  };

  const ask = (q: Query) => {
    setQuery(q);
    void run(q, runtime, company);
    // On a phone the results sit below the controls.
    if (window.matchMedia('(max-width: 999px)').matches) requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ block: 'start' }));
  };
  const changeRuntime = (v: Runtime) => {
    setRuntime(v);
    if (query) void run(query, v, company);
  };
  const changeCompany = (v: Company) => {
    setCompany(v);
    if (query) void run(query, runtime, v);
  };
  /** "Did you mean": the request again, with the title in place of the phrase the catalog lacks. */
  const askTitle = (d: DidYouMean) => {
    if (query?.kind !== 'text') return;
    const next = withTitle(query.text, d.phrase, d.title);
    setText(next);
    ask({ kind: 'text', text: next });
    // The button leaves with the answer it was in: the focus goes to the results heading.
    resultsRef.current?.focus({ preventScroll: true });
  };
  /** "Change limits" on a card: the limits open and take the focus. */
  const changeLimits = () => {
    setLimitsOpen(true);
    document.getElementById(FILTERS_TOGGLE)?.focus();
  };
  const presetShown = preset?.fromAnswer === true && company === preset.company;

  return (
    <>
      <section className="hero hero-compact hero-tonight" aria-labelledby="tonight-title">
        <p className="eyebrow visually-hidden-narrow">{t.app.tagline}</p>
        <h1 className="page-title" id="tonight-title">
          {t.tonight.title}
        </h1>
        <p className="lead visually-hidden-narrow">{t.tonight.lead}</p>
        {/* Both blocks are always rendered; `data-visitor` on <html> shows at most one (screens.css). */}
        <p className="first-run" data-testid="first-run">
          <span>{t.tonight.firstRunTitle}</span>
          <Link className="tap-link" href="/onboarding">
            {t.tonight.firstRunAction}
          </Link>
          <button type="button" className="link-button" onClick={dismissFirstRun}>
            {t.tonight.firstRunLater}
          </button>
        </p>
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
        <div className="controls controls-tight panel">
          <MoodPicker value={query?.kind === 'mood' ? query.moodId : null} onPick={(moodId) => ask({ kind: 'mood', moodId })} />
          <TonightFilters
            open={limitsOpen}
            onOpen={setLimitsOpen}
            text={text}
            onText={setText}
            onSubmit={(typed) => ask({ kind: 'text', text: typed })}
            runtime={runtime}
            onRuntime={changeRuntime}
            company={company}
            onCompany={changeCompany}
            companyNote={presetShown && <span data-testid="company-preset">{t.company.preset}</span>}
          />
        </div>

        <section className="results" aria-labelledby="results-title" aria-busy={view.status === 'loading'}>
          <div className="results-head">
            <h2 className="section-title" id="results-title" ref={resultsRef} tabIndex={-1}>
              {t.tonight.resultsTitle}
            </h2>
            {view.status === 'done' && <UnderstoodChips understood={view.data.understood} />}
          </div>
          <PickList
            view={view}
            idle={t.tonight.idle}
            lovedAxes={live?.lovedAxes}
            onRefresh={refresh}
            onRated={setLive}
            onMore={more}
            onRestart={restart}
            onReplace={replace}
            onRestore={restore}
            onChangeLimits={changeLimits}
            onDidYouMean={askTitle}
          />
        </section>
      </div>
    </>
  );
}
