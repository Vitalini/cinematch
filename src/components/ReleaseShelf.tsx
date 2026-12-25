'use client';

import { ChevronDown } from 'lucide-react';
import type { Company } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import { artGround } from './film-art.ts';
import { LinkRow } from './LinkRow.tsx';
import { LoadError } from './LoadState.tsx';
import { releaseArt, ReleaseRow, ReleaseSkeleton, useReleaseSaves } from './ReleaseRow.tsx';
import { releasesHref } from './releases-href.ts';
import { focusReleases, RELEASES_TITLE, type Releases } from './useReleases.ts';
import { isNewSince } from './visits.ts';

const SHELF_ROWS = 3;

/** Brings the shelf to the top of the screen, with the focus on its heading. */
export function showReleases() {
  document.getElementById(RELEASES_TITLE)?.scrollIntoView({ block: 'start' });
  focusReleases();
}

const Way = ({ at }: { at: 'line' | 'pill' }) => (
  <button type="button" className={`release-${at}`} onClick={showReleases} data-testid={`release-${at}`}>
    <span className="link-row-name">{t.releases.title}</span>
    <span className="link-row-value">{t.releases.entry}</span>
    <ChevronDown className="icon" aria-hidden="true" />
  </button>
);

/**
 * The way from the chooser to the shelf, in one line over the moods. The place is held from the first
 * paint: with no film to go to the line says why, and it is empty when the lists were never filled.
 */
export function ReleaseLine({ releases }: { releases: Releases }) {
  const list = releases.status === 'done' ? releases.list : null;
  if (releases.status === 'loading' || list?.items.length) return <Way at="line" />;
  return (
    <p className="release-line" data-testid="release-line">
      {releases.status === 'error' ? t.releases.failed : list && (list.empty === 'stale' ? t.releases.stale(list.asOf!) : t.releases.noMatch)}
    </p>
  );
}

/**
 * The way from the open pick to the shelf where the dock can cover `ReleaseEntry`: one line on the picture,
 * before the title for a keyboard too. The styles show one of the two, and neither under the open chooser.
 */
export const ReleasePill = ({ releases }: { releases: Releases }) => releases.status !== 'none' && <Way at="pill" />;

/** The way from the open pick to the shelf, under the row of films. Its covers are the grounds of the pictures, so it decodes none. */
export function ReleaseEntry({ releases }: { releases: Releases }) {
  if (releases.status === 'none') return null;
  // Empty covers hold the place while the list loads and when it fails, so the words do not move.
  const covers = releases.status === 'done' ? releases.list.items.slice(0, SHELF_ROWS).map((item) => artGround(releaseArt(item))) : Array<undefined>(SHELF_ROWS).fill(undefined);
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
  const saves = useReleaseSaves();
  if (releases.status === 'none') return null;
  const list = releases.status === 'done' ? releases.list : null;
  const kids = list?.company === 'kids';
  return (
    <section className="release-shelf release-films" aria-labelledby={RELEASES_TITLE} aria-busy={releases.status === 'loading'} data-testid="release-shelf">
      <div>
        <h2 className="section-title" id={RELEASES_TITLE} tabIndex={-1}>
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
        {releases.status === 'loading' && <ReleaseSkeleton rows={SHELF_ROWS} />}
        {releases.status === 'error' && <LoadError testId="releases-error" message={releases.message} onRetry={() => (focusReleases(), releases.retry())} />}
        {list && (
          <>
            {list.items.length > 0 ? (
              <ul className="film-rows film-rows-crops">
                {list.items.slice(0, SHELF_ROWS).map((item) => (
                  <ReleaseRow key={item.id} item={item} isNew={isNewSince(item.listedAt, before)} saves={saves} />
                ))}
              </ul>
            ) : (
              list.empty !== 'stale' && <p data-testid="releases-empty">{t.releases.noMatch}</p>
            )}
            {(kids || minor) && <p data-testid="releases-rated-only">{t.releases.ratedOnly}</p>}
            <ul className="link-rows">
              <LinkRow name={t.releases.all(list.items.length)} href={releasesHref('now', company)} testId="releases-all" />
              {!kids && minor === false && <LinkRow name={t.releases.soon} href={releasesHref('soon', company)} testId="releases-soon" />}
            </ul>
          </>
        )}
        {saves.status}
      </div>
    </section>
  );
}
