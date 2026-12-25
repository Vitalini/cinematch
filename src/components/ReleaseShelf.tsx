'use client';

import { ChevronDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Company } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import type { ProfileReleaseList } from '../server/releases.ts';
import { api } from './api-client.ts';
import { artGround } from './film-art.ts';
import { LinkRow } from './LinkRow.tsx';
import { LOAD_LIMIT_MS, LoadError, loadErrorText } from './LoadState.tsx';
import { releaseArt, ReleaseRow } from './ReleaseRow.tsx';
import { useRowChanges } from './useRowChanges.tsx';
import { isNewSince, noteUse } from './visits.ts';

const SHELF_ROWS = 3;
const HEADING = 'releases-title';

/** `none`: the lists were never filled, so nothing of them shows. */
export type Releases = { status: 'loading' } | { status: 'none' } | { status: 'error'; message: string; retry(): void } | { status: 'done'; list: ProfileReleaseList };

/**
 * The new releases of this profile, asked for once `ready`. `company` is only a company the person
 * chose; without one the server applies the preset of the "About you" answers. Another company drops
 * the list in the same render, and the answer of the earlier request with it.
 */
export function useReleases(ready: boolean, company: Company | undefined): Releases {
  const [answer, setAnswer] = useState<{ company: Company | undefined; list?: ProfileReleaseList; error?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    const settle = (result: { list: ProfileReleaseList } | { error: string }) => !ctrl.signal.aborted && setAnswer({ company, ...result });
    const query = new URLSearchParams({ window: 'now', order: 'views', ...(company && { company }) });
    api<ProfileReleaseList>(`/api/v1/profile/fresh?${query}`, { signal: ctrl.signal, timeoutMs: LOAD_LIMIT_MS })
      .then((list) => settle({ list }))
      .catch((err) => settle({ error: loadErrorText(err, t.releases.failed) }));
    return () => ctrl.abort();
  }, [ready, company, attempt]);
  if (!answer || answer.company !== company) return { status: 'loading' };
  const { list, error } = answer;
  if (!list) {
    const retry = () => {
      setAnswer(null);
      setAttempt((n) => n + 1);
    };
    return { status: 'error', message: error!, retry };
  }
  return list.asOf == null ? { status: 'none' } : { status: 'done', list };
}

let listening = false;

/** The start of the visit before this one, read once the page is live. Each tap and key, on any later screen too, keeps the visit going. */
export function useVisitBefore(): number | null {
  const [before, setBefore] = useState<number | null>(null);
  useEffect(() => {
    setBefore(noteUse(Date.now()));
    if (listening) return;
    listening = true;
    for (const use of ['pointerdown', 'keydown']) document.addEventListener(use, () => noteUse(Date.now()), { capture: true, passive: true });
  }, []);
  return before;
}

/** Brings the shelf to the top of the screen, with the focus on its heading. */
export function showReleases() {
  const heading = document.getElementById(HEADING);
  heading?.scrollIntoView({ block: 'start' });
  heading?.focus({ preventScroll: true });
}

/** The way from the open pick to the shelf. Its covers are the grounds of the pictures, so it decodes none. */
export function ReleaseEntry({ releases }: { releases: Releases }) {
  if (releases.status === 'none') return null;
  // Empty covers hold the place while the list loads, so the words do not move.
  const covers = releases.status === 'done' ? releases.list.items.slice(0, SHELF_ROWS).map((item) => artGround(releaseArt(item))) : releases.status === 'loading' ? Array<undefined>(SHELF_ROWS).fill(undefined) : [];
  return (
    <button type="button" className="release-entry" onClick={showReleases} data-testid="release-entry">
      {covers.length > 0 && (
        <span className="release-covers" aria-hidden="true">
          {covers.map((background, i) => (
            <span key={i} style={{ background }} />
          ))}
        </span>
      )}
      <span className="link-row-text">
        <span className="link-row-name">{t.releases.title}</span>
        <span className="link-row-value">{t.releases.entry}</span>
      </span>
      <ChevronDown className="icon" aria-hidden="true" />
    </button>
  );
}

/**
 * "New releases" under Tonight: the three most read films of the last 8 weeks that this profile may
 * see, then the ways to the whole lists. `minor`: an age rule applies, null while that is not known.
 */
export function ReleaseShelf({ releases, company, minor, before }: { releases: Releases; company: Company | undefined; minor: boolean | null; before: number | null }) {
  const changes = useRowChanges();
  if (releases.status === 'none') return null;
  const list = releases.status === 'done' ? releases.list : null;
  const kids = list?.company === 'kids';
  const href = (view?: 'soon') => {
    const query = String(new URLSearchParams({ ...(view && { view }), ...(company && { company }) }));
    return `/new-releases${query && `?${query}`}`;
  };
  return (
    <section className="release-shelf" aria-labelledby={HEADING} aria-busy={releases.status === 'loading'} data-testid="release-shelf">
      <div>
        <h2 className="section-title" id={HEADING} tabIndex={-1}>
          {t.releases.title}
        </h2>
        <p>{t.releases.lead}</p>
        {/* The line has its place before the day is known, so the rows do not move. */}
        <p data-testid="releases-as-of">{!list ? '\u00a0' : list.stale ? t.releases.stale(list.asOf!) : `${t.releases.order} · ${t.releases.asOf(list.asOf!)}`}</p>
        <p className="visually-hidden" role="status">
          {releases.status === 'loading' && t.releases.loading}
        </p>
      </div>
      <div>
        {releases.status === 'loading' && (
          <div className="film-rows film-rows-crops" aria-hidden="true">
            {Array.from({ length: SHELF_ROWS }, (_, i) => (
              <div key={i} className="film-row-main">
                <div className="film-row-crop skeleton-block" />
                <div className="film-row-text">
                  <div className="skeleton-line" />
                  <div className="skeleton-line short" />
                </div>
              </div>
            ))}
          </div>
        )}
        {releases.status === 'error' && <LoadError testId="releases-error" message={releases.message} onRetry={releases.retry} />}
        {list && (
          <>
            {list.items.length > 0 ? (
              <ul className="film-rows film-rows-crops">
                {list.items.slice(0, SHELF_ROWS).map((item) => (
                  <ReleaseRow key={item.id} item={item} isNew={isNewSince(item.listedAt, before)} changes={changes} />
                ))}
              </ul>
            ) : (
              list.empty !== 'stale' && <p data-testid="releases-empty">{t.releases.noMatch}</p>
            )}
            {(kids || minor) && <p data-testid="releases-rated-only">{t.releases.ratedOnly}</p>}
            <ul className="link-rows">
              <LinkRow name={t.releases.all(list.items.length)} href={href()} testId="releases-all" />
              {!kids && minor === false && <LinkRow name={t.releases.soon} href={href('soon')} testId="releases-soon" />}
            </ul>
          </>
        )}
        {changes.status}
      </div>
    </section>
  );
}
