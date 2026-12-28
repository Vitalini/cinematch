'use client';

import { ArrowDownUp, ShieldCheck, Square, SquareCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { t } from '../i18n/index.ts';
import type { ReleaseListWindow } from '../server/release-list.ts';
import type { ProfileReleaseItem, ReleaseCompany, ReleaseOrder } from '../server/releases.ts';
import { closesOnEscape } from './escape.ts';
import { FilmArt } from './FilmArt.tsx';
import { LoadError } from './LoadState.tsx';
import { factsLine, releaseArt, ReleaseDetail, releaseFacts, releaseReason, ReleaseRow, ReleaseSkeleton, useReleaseSaves, type ReleaseSaves } from './ReleaseRow.tsx';
import { releasesHref } from './releases-href.ts';
import { tonightProfile } from './tonight-request.ts';
import { focusReleases, useReleases, useVisitBefore } from './useReleases.ts';
import { useWide } from './useWide.ts';
import { isNewSince } from './visits.ts';

const PANE = 'release-pane';
/** The films to come that show at first, and that "Show 20 more" adds. */
const STEP = 20;
const LONG_TITLE = 28;

type Group = { title?: string; items: readonly ProfileReleaseItem[] };
type Channel = 'cinema' | 'home';
type Profile = { minor: boolean; hasTaste: boolean };

/** A film with a stated release that a person can watch at home. A film that states no channel is left out: nothing is known. */
const atHome = (item: ProfileReleaseItem) => item.channels.some((c) => c !== 'cinema');

/** What the list says when no film passes the filters that are on. */
const noMatchOf = (cinema: boolean, home: boolean) =>
  cinema && home
    ? { id: 'no-both', title: t.releases.noBoth, text: t.releases.noBothText }
    : home
      ? { id: 'no-home', title: t.releases.noHome, text: t.releases.noHomeText }
      : { id: 'no-cinema', title: t.releases.noCinema, text: t.releases.noCinemaText };

/** The films to come under the month of their release; they arrive in the order of their days. */
function byMonth(items: readonly ProfileReleaseItem[]): Group[] {
  const months = new Map<string, ProfileReleaseItem[]>();
  for (const item of items) {
    const month = t.releases.month(item.releaseDate);
    months.set(month, [...(months.get(month) ?? []), item]);
  }
  return [...months].map(([title, films]) => ({ title, items: films }));
}

/** The profile first, then the list: its age rule decides what the page may show. */
function useProfile() {
  const [profile, setProfile] = useState<Profile | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    tonightProfile()
      .then(({ summary, minor }) => live && setProfile({ minor, hasTaste: summary.tasteFilms > 0 }))
      .catch(() => live && setProfile('failed'));
    return () => {
      live = false;
    };
  }, [attempt]);
  const retry = () => {
    setProfile(null);
    setAttempt((n) => n + 1);
  };
  return { profile: profile === 'failed' ? null : profile, failed: profile === 'failed', retry };
}

/**
 * One release list in full: the films of the last 8 weeks, or the films to come by month. On a phone
 * a film opens in its row; on a laptop it shows in the pane beside the list.
 */
export function ReleaseList({ view, company }: { view: ReleaseListWindow; company?: ReleaseCompany }) {
  const soon = view === 'soon';
  const { profile, failed, retry } = useProfile();
  const [order, setOrder] = useState<ReleaseOrder>('views');
  const [limit, setLimit] = useState(STEP);
  const [selected, setSelected] = useState<string | null>(null);
  const [channels, setChannels] = useState<readonly Channel[]>(useSearchParams().getAll('channel').filter((c) => c === 'cinema' || c === 'home'));
  const cinemaOnly = channels.includes('cinema') && !soon;
  const homeOnly = channels.includes('home') && !soon;
  const releases = useReleases(profile != null, { window: view, order, company });
  const before = useVisitBefore();
  const saves = useReleaseSaves();
  const wide = useWide();
  const listBox = useRef<HTMLDivElement>(null);
  const filters = useRef<HTMLDivElement>(null);

  const list = releases.status === 'done' ? releases.list : null;
  const loading = !failed && releases.status === 'loading';
  const restricted = profile?.minor || list?.company === 'kids';
  const all = list && !(soon && restricted) ? list.items : [];
  const matches = (items: readonly ProfileReleaseItem[]) => items.filter((i) => (!cinemaOnly || i.cinemaRelease) && (!homeOnly || atHome(i)));
  const found = matches(all);
  const items = soon ? found.slice(0, limit) : found;
  const byTaste = order === 'taste' && !soon;
  const compared = matches(all.slice(0, list?.compared ?? 0));
  const groups: Group[] = soon ? byMonth(items) : byTaste ? [{ items: compared }, { title: t.releases.notCompared, items: found.slice(compared.length) }] : [{ items }];
  const current = items.find((i) => i.id === selected) ?? items[0];

  /** The filters stand in the address, so a reload and Back keep them. */
  const filter = (next: readonly Channel[]) => {
    setChannels(next);
    const url = new URL(window.location.href);
    url.searchParams.delete('channel');
    for (const channel of next) url.searchParams.append('channel', channel);
    window.history.replaceState(null, '', url);
  };
  const showMore = () => {
    flushSync(() => setLimit(limit + STEP));
    listBox.current?.querySelectorAll<HTMLElement>('.film-row-open')[limit]?.focus();
  };
  const showFilm = (id: string) => {
    flushSync(() => setSelected(id));
    document.getElementById(`${PANE}-title`)?.focus({ preventScroll: true });
  };
  const backToRow = () => listBox.current?.querySelector<HTMLElement>('.film-row-open[aria-current]')?.focus();

  let state: ReactNode = null;
  if (failed || releases.status === 'error') state = <LoadError testId="releases-error" message={releases.status === 'error' ? releases.message : t.releases.failed} onRetry={() => (focusReleases(), releases.status === 'error' ? releases.retry() : retry())} />;
  else if (releases.status === 'none') state = <State id="never-filled" title={t.releases.neverFilled} />;
  else if (list && soon && restricted)
    state = (
      <State id="soon-closed" title={t.releases.soonClosed} text={t.releases.soonClosedText}>
        <Link className="button" href={releasesHref('now', company)}>
          {t.releases.toRecent}
        </Link>
      </State>
    );
  else if (list?.empty === 'stale') state = <State id="stale" title={t.releases.stale(list.asOf!)} />;
  else if (list && all.length === 0) state = <State id="no-match" title={soon ? t.releases.noSoon : t.releases.noMatch} text={restricted ? t.releases.ratedOnly : undefined} />;
  else if (list && items.length === 0)
    state = (
      <State {...noMatchOf(cinemaOnly, homeOnly)}>
        <button
          type="button"
          className="button"
          onClick={() => {
            const first = cinemaOnly ? 0 : 1;
            filter([]);
            filters.current?.querySelectorAll('input')[first]?.focus();
          }}
        >
          {t.releases.clearFilter}
        </button>
      </State>
    );
  // A list without films has nothing to filter or to order. After a failed one the earlier order is still a choice.
  const tools = loading || releases.status === 'error' || all.length > 0;
  /** The order is a choice only for a taste. Until the profile answers, both stand in the page and `data-visitor` on <html> shows one. */
  const asking = !soon && !profile && !failed;
  const choice = !soon && profile?.hasTaste;

  return (
    <>
      <section className="release-side" aria-label={t.releases.views[view]} aria-busy={loading} data-testid="release-list">
        <p className="release-lead">{soon ? t.releases.soonLead : t.releases.nowLead}</p>
        {/* The lines have their places before the list is known, so nothing under them moves. */}
        <p className="release-count" data-testid="releases-as-of">
          {list ? (
            <>
              {items.length > 0 && (
                <>
                  <strong>{t.releases.count(found.length, items.length)}</strong>
                  {' · '}
                </>
              )}
              {t.releases.asOf(list.asOf!)}
            </>
          ) : (
            '\u00a0'
          )}
        </p>
        <p className="visually-hidden" role="status">
          {loading && t.releases.loading}
        </p>
        {tools && (
          <div className="lists-head release-tools">
            {!soon && (
              <div ref={filters} className="release-filters">
                {(
                  [
                    ['cinema', t.releases.cinemaOnly, cinemaOnly],
                    ['home', t.releases.homeOnly, homeOnly],
                  ] satisfies Array<[Channel, string, boolean]>
                ).map(([channel, label, on]) => (
                  <label key={channel} className="release-filter">
                    <input type="checkbox" checked={on} onChange={() => filter(on ? channels.filter((c) => c !== channel) : [...channels, channel])} />
                    {on ? <SquareCheck className="icon release-box" aria-hidden="true" /> : <Square className="icon release-box" aria-hidden="true" />}
                    {label}
                  </label>
                ))}
              </div>
            )}
            <span className="lists-order" data-asking={asking || undefined}>
              <ArrowDownUp className="icon" aria-hidden="true" />
              {(choice || asking) && (
                <select className="select" aria-label={t.releases.orderLabel} value={order} onChange={(e) => setOrder(e.target.value as ReleaseOrder)}>
                  {(['views', 'taste'] as const).map((o) => (
                    <option key={o} value={o}>
                      {t.releases.orders[o]}
                    </option>
                  ))}
                </select>
              )}
              {!choice && <span>{soon ? t.releases.byDay : t.releases.order}</span>}
            </span>
          </div>
        )}
        {homeOnly && tools && (
          <p className="release-count" data-testid="releases-unstated">
            {list ? t.releases.unstated(all.filter((i) => i.channels.length === 0).length) : '\u00a0'}
          </p>
        )}
        {list?.stale && list.empty !== 'stale' && (
          <p className="release-note" data-testid="releases-stale">
            {t.releases.stale(list.asOf!)}
          </p>
        )}
        {!soon && restricted && items.length > 0 && (
          <p className="release-note" data-testid="releases-rated-only">
            <ShieldCheck className="icon" aria-hidden="true" />
            {t.releases.ratedOnly}
          </p>
        )}
        {byTaste && tools && (
          <p className="release-count" data-testid="releases-compared">
            {list ? t.releases.compared(compared.length, found.length) : '\u00a0'}
          </p>
        )}
        {loading && <ReleaseSkeleton rows={4} />}
        <div ref={listBox}>
          {groups.map(
            ({ title, items: films }) =>
              films.length > 0 && (
                <section key={title ?? view} aria-label={title ?? t.releases.views[view]}>
                  <h2 className={title ? 'release-group' : 'visually-hidden'}>{title ?? t.releases.views[view]}</h2>
                  <ul className="film-rows film-rows-crops">
                    {films.map((item) => (
                      <ReleaseRow
                        key={item.id}
                        item={item}
                        isNew={isNewSince(item.listedAt, before)}
                        saves={saves}
                        soon={soon}
                        startOpen={all.length === 1}
                        pane={wide ? { id: PANE, current: item === current, show: () => showFilm(item.id) } : undefined}
                      />
                    ))}
                  </ul>
                </section>
              ),
          )}
        </div>
        {items.length < found.length && (
          <button type="button" className="button button-ghost release-more" onClick={showMore}>
            {t.releases.more}
          </button>
        )}
        {list && (
          <p className="release-note release-sources" data-testid="releases-sources">
            {t.releases.sourcesLine} {!soon && list.viewsThrough && t.releases.viewsLine(list.viewsThrough)}
          </p>
        )}
        {saves.status}
      </section>
      {state && <div className="release-empty">{state}</div>}
      {wide && current && <Pane key={current.id} item={current} soon={soon} saves={saves} onLeave={backToRow} />}
    </>
  );
}

function State({ id, title, text, children }: { id: string; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="release-state" data-testid={`releases-${id}`}>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

/** The film of the current row, beside the list. Escape goes back to the row. */
function Pane({ item, soon, saves, onLeave }: { item: ProfileReleaseItem; soon: boolean; saves: ReleaseSaves; onLeave(): void }) {
  const reason = releaseReason(item);
  return (
    <section className="release-pane" id={PANE} aria-labelledby={`${PANE}-title`} data-testid="release-pane" onKeyDown={(e) => closesOnEscape(e) && onLeave()}>
      <div className="release-scene">
        <FilmArt film={releaseArt(item)} size="full" drawn />
      </div>
      <div className="release-film">
        <h3 className={item.title.length > LONG_TITLE ? 'release-name release-name-long' : 'release-name'} id={`${PANE}-title`} tabIndex={-1}>
          {item.title}
        </h3>
        <p className="card-facts">{factsLine(releaseFacts(item, soon))}</p>
        {reason && <p className="card-why">{reason}</p>}
        <ReleaseDetail item={item} saves={saves} soon={soon} />
      </div>
    </section>
  );
}
