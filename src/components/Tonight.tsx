'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import type { Company } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import type { SeedFilm } from '../server/api.ts';
import { KIDS_RE } from '../server/kids-words.ts';
import type { RequestPart } from '../server/request-parts.ts';
import { api } from './api-client.ts';
import { FoldedRequest, subjectOf } from './FoldedRequest.tsx';
import { FreeTextInput } from './FreeTextInput.tsx';
import { MoodPicker } from './MoodPicker.tsx';
import { PICKS_K } from './pick-chain.ts';
import { PickList, type DidYouMean } from './PickList.tsx';
import { ReleaseEntry, ReleaseLine, ReleasePill, ReleaseShelf, showReleases } from './ReleaseShelf.tsx';
import { ReleaseStrip } from './ReleaseStrip.tsx';
import { companyField, keptCompany, tonightProfile, withTitle, type Preset } from './tonight-request.ts';
import { hasEarlierRatings, keepRequest, lastRequest, likeQuery, markShown, requestBody, takeEarlierRatings, wasShown, withLastLimits, type Query, type TonightRequest } from './tonight-session.ts';
import { Theatre } from './Theatre.tsx';
import { SeedModifiers, type OfferedModifier } from './SeedModifiers.tsx';
import { FILTERS_TOGGLE, limitsLine, minutesOf, TonightFilters, type Runtime } from './TonightFilters.tsx';
import { UnderstoodChips } from './UnderstoodChips.tsx';
import { usePicks } from './usePicks.ts';
import { usePageMarks } from './useRatings.ts';
import { useReleases, useVisitBefore } from './useReleases.ts';
import { dismissFirstRun, parseSummary, storedSummary, TASTE_NOTE_SCRIPT, type Summary } from './visitor.ts';

const noSubscribe = () => () => {};

/** The request Tonight opens with: the film of the address with the limits of the last request, else that last request. */
function openingRequest(like: SeedFilm | null): TonightRequest | null {
  return like ? withLastLimits(likeQuery(like)) : lastRequest();
}

/**
 * Tonight's picks. Before a request: the moods, the text field and the limits line. A request folds
 * them into one line over the open film, and "Change" opens them again with the same values. The About you
 * company answer presets the company; the last request comes back when this visit returns to the screen
 * (`tonight-session.ts`) and is never saved. `like` is the film of a "Films like this" address
 * (`/?like=<id>`); `unknown` says that the address names no film to compare with.
 */
export function Tonight({ like = null, unknown = false }: { like?: SeedFilm | null; unknown?: boolean }) {
  // The server never keeps a request, so its HTML and a first load start with the address alone.
  const [kept] = useState(() => openingRequest(like));
  const [runtime, setRuntime] = useState<Runtime>(kept?.runtime ?? 'any');
  /** Null until the preset arrives or a company is chosen. */
  const [company, setCompany] = useState<Company | null>(kept?.company ?? null);
  const [preset, setPreset] = useState<Preset | null>(kept?.preset ?? null);
  const [drop, setDrop] = useState<readonly RequestPart[]>(kept?.drop ?? []);
  const [text, setText] = useState(kept?.query.kind === 'text' ? kept.query.text : '');
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [query, setQuery] = useState<Query | null>(kept?.query ?? null);
  const [folded, setFolded] = useState(kept !== null);
  const { view, run: request, more, restart, retry, replace, restore, clear } = usePicks();
  /** The line over the first set after Taste, for a request that was on screen before. Its place is held from the start, so it moves no card. */
  const [awaitsChanged, setAwaitsChanged] = useState(() => kept !== null && hasEarlierRatings() && wasShown(requestBody(kept)));
  const [changed, setChanged] = useState<{ requestId: string; count: number } | null>(null);
  const [live, setLive] = useState<Summary | null>(null);
  /** One film can stand in the picks and on the shelf. */
  const pageMarks = usePageMarks();
  /** The profile has answered or failed: the new releases ask after it, with the age rule it gave. */
  const [settled, setSettled] = useState(false);
  /** An age rule applies to the viewer; null while it is not known. */
  const [minor, setMinor] = useState<boolean | null>(null);
  // Until the profile answers, the text follows the summary the head script decided from.
  const stored = useSyncExternalStore(noSubscribe, storedSummary, () => null);
  // The note script exists only in the server HTML, for the first paint. React never runs a script
  // it renders on the client (a client-side navigation to this page), and logs an error for one.
  const serverHtml = useSyncExternalStore(noSubscribe, () => false, () => true);
  const tasteFilms = (live ?? parseSummary(stored))?.tasteFilms ?? 0;
  const modelReady = useRef(false);
  /** Which pick is open, for the folded request. */
  const [position, setPosition] = useState('');
  const moodsRef = useRef<HTMLFieldSetElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (kept) void run(kept.query, kept.runtime, kept.company, kept.drop);
    // Only the first answer sets the chip, and only while no company is chosen.
    tonightProfile()
      .then((p) => {
        setLive(p.summary);
        setPreset(p.preset);
        setCompany((c) => (kept && c === kept.company ? keptCompany(kept, p.preset.company) : (c ?? p.preset.company)));
        setMinor(p.minor);
      })
      .catch(() => {})
      .finally(() => setSettled(true));
    // Asking for health also starts loading the language model on the server.
    api<{ model: string }>('/api/v1/health')
      .then((h) => {
        modelReady.current = h.model === 'ready';
      })
      .catch(() => {});
  }, []);

  // The second ranking is a request of its own, sent once the cards are on screen: they never wait for it.
  const answer = view.status === 'done' && !view.failed && !view.refreshing && view.items.length > 0 ? view.data : null;
  useEffect(() => {
    if (!answer || view.status !== 'done') return;
    const again = wasShown(view.request);
    markShown(view.request);
    if (!hasEarlierRatings()) return;
    const ratingsBefore = takeEarlierRatings();
    const answered = answer.requestId;
    // A first set has no set before it to differ from, and picks of a browser without a profile have no record.
    if (!again || !answered) return setAwaitsChanged(false);
    api<{ changedByRatings: string[] }>('/api/v1/recommend/changed', { method: 'POST', body: { requestId: answered, ratingsBefore } })
      .then((r) => setChanged({ requestId: answered, count: r.changedByRatings.length }))
      .catch(() => {})
      .finally(() => setAwaitsChanged(false));
  }, [answer]);
  // A replaced card is not one of the picks the line counts.
  const compared = changed && view.status === 'done' && view.items.every((i) => i.requestId === changed.requestId);
  const changedLine = compared ? t.tonight.changedByRatings(changed.count, view.items.length) : '';

  const run = async (q: Query, rt: Runtime, co: Company | null, without: readonly RequestPart[]) => {
    setDrop(without);
    const asked: TonightRequest = { query: q, runtime: rt, company: co, preset, drop: without };
    keepRequest(asked);
    const ok = await request(requestBody(asked), { slowModel: q.kind === 'text' && !modelReady.current });
    if (ok && q.kind === 'text') modelReady.current = true;
    return ok;
  };

  /** `without`: the parts taken back; a new request has them all again. */
  const ask = async (q: Query, rt = runtime, co = company, without: readonly RequestPart[] = []) => {
    const from = document.activeElement;
    // The address names a film only while its picks show.
    if (q.kind !== 'like' && window.location.search) window.history.replaceState(null, '', '/');
    setQuery(q);
    setFolded(true);
    setLimitsOpen(false);
    requestAnimationFrame(() => window.scrollTo(0, 0));
    if (!(await run(q, rt, co, without))) return;
    // The heading takes the focus, unless the person has moved on to another control meanwhile.
    requestAnimationFrame(() => {
      const now = document.activeElement;
      if (now === from || now === document.body) resultsRef.current?.focus({ preventScroll: true });
    });
  };

  /** The request before "Films like this", which comes back when the address no longer names a film. */
  const beforeLike = useRef<TonightRequest | null>(null);
  const opened = useRef(like);
  // "Films like this" on a card of this page, the browser's Back, or the Tonight tab: the address changed, the page stayed.
  useEffect(() => {
    if (opened.current === like) return;
    opened.current = like;
    if (like) {
      if (query?.kind !== 'like') beforeLike.current = lastRequest();
      return void ask(likeQuery(like));
    }
    if (query?.kind !== 'like') return;
    const before = beforeLike.current;
    beforeLike.current = null;
    if (before) {
      const co = keptCompany(before, preset?.company ?? company);
      setRuntime(before.runtime);
      setCompany(co);
      return void ask(before.query, before.runtime, co, before.drop);
    }
    keepRequest(null);
    clear();
    setQuery(null);
    setFolded(false);
  }, [like]);
  const notesRef = useRef<HTMLDivElement>(null);
  /** The modifier pressed last, while it still has the focus. */
  const pressed = useRef<string | null>(null);
  // The chips stand on the card, and an answer brings a new card: the pressed chip gets its focus back.
  useLayoutEffect(() => {
    if (!pressed.current) return;
    if (document.activeElement === document.body) notesRef.current?.querySelector<HTMLElement>(`[data-modifier="${pressed.current}"]`)?.focus({ preventScroll: true });
    if (view.status !== 'loading') pressed.current = null;
  }, [view]);
  /** A modifier asks again at once, and the page does not move. */
  const changeModifiers = (modifiers: OfferedModifier[]) => {
    if (query?.kind !== 'like') return;
    pressed.current = (document.activeElement as HTMLElement | null)?.dataset.modifier ?? null;
    const next = { ...query, modifiers };
    setQuery(next);
    void run(next, runtime, company, drop);
  };
  /** The chooser again, with the same values and the focus on what was chosen. */
  const openChooser = () => {
    flushSync(() => setFolded(false));
    window.scrollTo(0, 0);
    if (query?.kind === 'mood') moodsRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    else textRef.current?.focus();
  };
  const changeRuntime = (v: Runtime) => {
    setRuntime(v);
    if (query) void run(query, v, company, drop);
  };
  const changeCompany = (v: Company) => {
    setCompany(v);
    if (query) void run(query, runtime, v, drop);
  };
  /** The same request without one part: a chip's remove mark, or a row of a request no film fits. */
  const dropPart = (part: RequestPart) => {
    if (!query) return;
    // The limits panel holds a length and a company of its own, and a film request its modifiers.
    const rt = part === 'runtime' ? 'any' : runtime;
    const co = part === 'company' ? 'solo' : company;
    setRuntime(rt);
    setCompany(co);
    if (query.kind === 'like' && query.modifiers.some((m) => m === part)) void ask({ ...query, modifiers: query.modifiers.filter((m) => m !== part) }, rt, co, drop);
    else void ask(query, rt, co, [...new Set([...drop, part])]);
  };
  /** "Did you mean": the request again, with the title in place of the phrase the catalog lacks. */
  const askTitle = (d: DidYouMean) => {
    if (query?.kind !== 'text') return;
    const next = withTitle(query.text, d.phrase, d.title);
    setText(next);
    void ask({ kind: 'text', text: next });
  };
  /** "Change limits" on a card or under a short set: the limits open under the bar and take the focus. */
  const changeLimits = () => {
    flushSync(() => setLimitsOpen(true));
    document.getElementById(FILTERS_TOGGLE)?.focus();
  };
  const closeLimits = () => {
    flushSync(() => setLimitsOpen(false));
    const toggle = document.getElementById(FILTERS_TOGGLE);
    // Under the folded request the whole line leaves with its panel.
    if (toggle?.offsetParent) toggle.focus();
    else resultsRef.current?.focus();
  };
  const understood = view.status === 'done' && !view.failed ? view.data.understood : undefined;
  // A sentence can name a length or a company, so its line shows the limits of the answer.
  const limits = understood && query?.kind === 'text' ? limitsLine(understood.maxRuntimeMin ?? null, understood.company) : limitsLine(minutesOf(runtime), company);
  // "Something for the kids" sets With kids for its films, so for the new releases too, also while the same request loads again.
  // Until its first answer the words decide; the answer then corrects a title like "The Addams Family".
  const shown = view.status === 'done' ? view : view.status === 'loading' ? view.kept : undefined;
  const saysKids = query?.kind === 'text' && (shown?.request.text === query.text ? shown.data.understood?.company === 'kids' : KIDS_RE.test(query.text));
  const typedKids = saysKids && !drop.includes('company');
  const chosen = companyField(typedKids ? 'kids' : company, preset?.company ?? null, drop.includes('company')).company;
  const releases = useReleases(settled, { window: 'now', order: 'views', company: chosen });
  const visitBefore = useVisitBefore();
  const picksShown = view.status === 'done' ? view.items.length : PICKS_K;
  const presetShown = preset?.fromAnswer === true && company === preset.company;

  return (
    <>
      <section className="hero hero-tonight" aria-labelledby="tonight-title" data-folded={folded || undefined}>
        {/* Under a folded request nobody sees the street, so its picture goes. */}
        {!folded && <Theatre />}
        <h1 className="question on-night" id="tonight-title" tabIndex={-1}>
          {t.tonight.title} <span>{t.tonight.titleEnd}</span>
        </h1>
        {!query && releases.status === 'done' && <ReleaseStrip films={releases.list.items} before={visitBefore} onShow={showReleases} />}
      </section>

      <div className="ask" data-folded={folded || undefined} data-limits={limitsOpen || undefined}>
        {query && folded && <FoldedRequest query={query} limits={limits} position={position} onChange={openChooser} />}
        <div className="ask-request">
          <FreeTextInput ref={textRef} text={text} onChange={setText} onSubmit={(typed) => void ask({ kind: 'text', text: typed })} />
          <TonightFilters open={limitsOpen} onOpen={setLimitsOpen} onDone={closeLimits} runtime={runtime} onRuntime={changeRuntime} company={company} onCompany={changeCompany} preset={presetShown} />
          <div className="ask-notes">
            {unknown && !query && (
              <p className="note" data-testid="like-unknown">
                {t.tonight.unknownFilm}
              </p>
            )}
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
          </div>
        </div>
        <ReleaseLine releases={releases} />
        <MoodPicker ref={moodsRef} value={query?.kind === 'mood' ? query.moodId : null} onPick={(moodId) => void ask({ kind: 'mood', moodId })} />
        <div className="taste">
          <p className="taste-note" data-testid="taste">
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
        {query && (
          <section className="results" aria-labelledby="results-title" aria-busy={view.status === 'loading'} data-request={query.kind}>
            <h2 className="visually-hidden" id="results-title" ref={resultsRef} tabIndex={-1}>
              {query.kind === 'taste' ? t.tonight.tasteTitle(picksShown) : t.tonight.resultsTitle(picksShown)}
            </h2>
            <PickList
              view={view}
              pageMarks={pageMarks}
              subject={subjectOf(query)}
              lovedAxes={live?.lovedAxes}
              onRetry={retry}
              onRated={setLive}
              onMore={more}
              onRestart={restart}
              onReplace={replace}
              onRestore={restore}
              onChangeLimits={changeLimits}
              onDidYouMean={askTitle}
              onDrop={dropPart}
              onPosition={setPosition}
              notes={
                <div className="results-notes" ref={notesRef}>
                  <p className="ratings-line" data-testid="ratings-line" data-waiting={awaitsChanged || (compared && !changedLine) || undefined}>
                    {changedLine}
                  </p>
                  <UnderstoodChips understood={understood} named={query.kind !== 'text'} onDrop={dropPart}>
                    {query.kind === 'like' && <SeedModifiers value={query.modifiers} onChange={changeModifiers} />}
                  </UnderstoodChips>
                </div>
              }
              before={<ReleasePill releases={releases} />}
              after={<ReleaseEntry releases={releases} />}
            />
            {/* The line itself moves with the open film, so it is read out from here. */}
            <p className="visually-hidden" role="status">
              {changedLine}
            </p>
          </section>
        )}
      </div>
      <ReleaseShelf releases={releases} company={chosen} minor={minor} before={visitBefore} pageMarks={pageMarks} />
    </>
  );
}
