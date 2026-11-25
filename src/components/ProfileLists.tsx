'use client';

import { Bookmark, EyeOff, History, Layers, SlidersHorizontal, ThumbsDown } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import { api, isAbort } from './api-client.ts';
import { fetchLists, RATINGS, removeFromList, sendReaction, type ListEntry, type ListName, type ProfileListsData } from './feedback-client.ts';
import { FilmCover } from './FilmCover.tsx';
import { RatingPicker } from './RatingPicker.tsx';
import { SeenToggle } from './SeenToggle.tsx';
import { ResetProfile } from './ResetProfile.tsx';
import { deleteWatch, putWatch, seriesCover, seriesMeta } from './SeriesCard.tsx';
import { Toast, toastOf, type ToastMessage } from './Toast.tsx';
import { useSeen } from './useSeen.ts';

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; lists: ProfileListsData; marked: number };
type Mode = 'watchlist' | 'history';

const KIND_LABEL: Partial<Record<ListEntry['kind'], string>> = { love: t.lists.loved, dislike: t.lists.disliked, seen: t.lists.seen };
const EMPTY_ICON = { watchlist: Bookmark, history: History, hidden: EyeOff, 'not-this': ThumbsDown } as const;
const isEmpty = (l: ProfileListsData) => Object.values(l).every((x) => x.length === 0);
/** The lists and the number of onboarding marks, which no list shows. */
const loadAll = async (signal?: AbortSignal): Promise<Load> => {
  const [lists, profile] = await Promise.all([fetchLists(signal), api<{ marked: number }>('/api/v1/profile', { signal })]);
  return { status: 'ready', lists, marked: profile.marked };
};

/**
 * The watchlist screen, or the history screen with the hidden and "not this" films and the
 * profile reset. Every change is saved at once and shows a status line.
 */
export function ProfileLists({ mode }: { mode: Mode }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  // A film marked seen on the watchlist moves to the history once its rating offer closes.
  const seen = useSeen({ say: setToast, onSettled: async () => setLoad(await loadAll()) });

  useEffect(() => {
    const ctrl = new AbortController();
    loadAll(ctrl.signal)
      .then(setLoad)
      .catch((err) => !isAbort(err) && setLoad({ status: 'error' }));
    return () => ctrl.abort();
  }, [attempt]);

  const reload = () => setAttempt((a) => a + 1);
  const say = (text: string, tone?: 'error') => setToast(toastOf({ text, tone }));

  /** Runs one change, then reloads the lists from the server. */
  const change = async (filmId: string, action: () => Promise<unknown>, done: string) => {
    setBusy(filmId);
    try {
      await action();
      say(done);
      setLoad(await loadAll());
    } catch {
      say(t.lists.failed, 'error');
    } finally {
      setBusy(null);
    }
  };
  const remove = (e: ListEntry, list: ListName) => change(e.film.id, () => removeFromList(e.film.id, list), t.lists.saved);
  /** A rating of 8 or more keeps a film loved (the server stores it so); clearing the rating of a loved film keeps it loved. */
  const rate = (e: ListEntry, value?: number) =>
    change(e.film.id, () => (value == null && e.kind === 'love' ? sendReaction(e.film.id, 'love') : sendReaction(e.film.id, 'seen', value != null ? { rating: value } : {})), t.lists.saved);

  if (load.status === 'loading')
    return (
      <div role="status">
        <p className="note">{t.lists.loading}</p>
        {[0, 1, 2].map((i) => (
          <div key={i} className="film-row skeleton" aria-hidden="true">
            <div className="cover cover-thumb skeleton-block" />
            <div className="film-row-text">
              <div className="skeleton-line" />
              <div className="skeleton-line short" />
            </div>
          </div>
        ))}
      </div>
    );
  if (load.status === 'error')
    return (
      <div className="state state-error" role="alert">
        <p>{t.lists.error}</p>
        <button
          type="button"
          className="button button-ghost"
          onClick={() => {
            setLoad({ status: 'loading' });
            reload();
          }}
        >
          {t.tonight.retry}
        </button>
      </div>
    );

  const { lists } = load;
  const noProfile = isEmpty(lists) && load.marked === 0;

  return (
    <div className="lists">
      {/* Above the lists, so a long history does not push it out of reach. */}
      {mode === 'history' && <ResetProfile onReset={reload} />}
      {noProfile ? (
        <div className="state" data-testid="no-profile">
          <SlidersHorizontal className="state-icon" aria-hidden="true" />
          <p>{t.lists.noProfile}</p>
          <div className="banner-actions">
            <Link className="button" href="/onboarding">
              {t.lists.noProfileAction}
            </Link>
            <Link className="button button-ghost" href="/">
              {t.lists.toTonight}
            </Link>
          </div>
        </div>
      ) : mode === 'watchlist' ? (
        <ListSection title={t.lists.watchlistTitle} count={lists.watchlist.length} empty={t.lists.watchlistEmpty} testId="watchlist" entries={lists.watchlist} hideTitle linkTonight>
          {(e) =>
            seen.offer === e.film.id ? (
              <RatingPicker title={e.film.title} busy={seen.busy === e.film.id} onRate={(n) => void seen.rate(e.film, n)} onSkip={() => void seen.skip(e.film)} />
            ) : (
              <div className="row-actions">
                <SeenToggle pressed={seen.stateOf(e.film.id).seen} busy={busy === e.film.id || seen.busy === e.film.id} onToggle={() => void seen.toggle(e.film, seen.stateOf(e.film.id))} />
                <button type="button" className="button button-ghost button-small" disabled={busy === e.film.id} aria-label={t.lists.removeLabel(e.film.title)} onClick={() => void remove(e, 'watchlist')}>
                  {t.lists.remove}
                </button>
              </div>
            )
          }
        </ListSection>
      ) : (
        <>
          <ListSection title={t.lists.historyTitle} count={lists.history.length} empty={t.lists.historyEmpty} testId="history" entries={lists.history} hideTitle linkTonight>
            {(e) => (
              <div className="row-actions">
                {KIND_LABEL[e.kind] && <span className={`badge badge-${e.kind}`}>{KIND_LABEL[e.kind]}</span>}
                <label className="visually-hidden" htmlFor={`rating-${e.film.id}`}>
                  {t.lists.ratingLabel(e.film.title)}
                </label>
                <select
                  id={`rating-${e.film.id}`}
                  className="select"
                  value={e.rating ?? ''}
                  disabled={busy === e.film.id}
                  onChange={(ev) => void rate(e, ev.target.value ? Number(ev.target.value) : undefined)}
                  data-testid="rating-select"
                >
                  <option value="">{t.lists.noRating}</option>
                  {RATINGS.map((n) => (
                    <option key={n} value={n}>
                      {t.lists.rating(n)}
                    </option>
                  ))}
                </select>
                <button type="button" className="button button-ghost button-small" disabled={busy === e.film.id} aria-label={t.lists.removeLabel(e.film.title)} onClick={() => void remove(e, 'history')}>
                  {t.lists.remove}
                </button>
              </div>
            )}
          </ListSection>
          <ListSection title={t.lists.hiddenTitle} lead={t.lists.hiddenLead} count={lists.hidden.length} empty={t.lists.hiddenEmpty} testId="hidden" entries={lists.hidden}>
            {(e) => (
              <div className="row-actions">
                <button type="button" className="button button-ghost button-small" disabled={busy === e.film.id} aria-label={t.lists.unhideLabel(e.film.title)} onClick={() => void remove(e, 'hidden')}>
                  {t.lists.unhide}
                </button>
              </div>
            )}
          </ListSection>
          <SeriesSection entries={lists.series} busy={busy} change={change} />
          {lists.not_this.length > 0 && (
            <ListSection title={t.lists.notThisTitle} lead={t.lists.notThisLead} count={lists.not_this.length} testId="not-this" entries={lists.not_this}>
              {(e) => (
                <div className="row-actions">
                  <button type="button" className="button button-ghost button-small" disabled={busy === e.film.id} aria-label={t.lists.showAgainLabel(e.film.title)} onClick={() => void remove(e, 'not_this')}>
                    {t.lists.showAgain}
                  </button>
                </div>
              )}
            </ListSection>
          )}
        </>
      )}
      <Toast message={toast} onClose={closeToast} />
    </div>
  );
}

function ListSection({
  title,
  lead,
  count,
  empty,
  entries,
  testId,
  hideTitle,
  linkTonight,
  children: actions,
}: {
  title: string;
  lead?: string;
  count: number;
  empty?: string;
  entries: readonly ListEntry[];
  testId: keyof typeof EMPTY_ICON;
  /** The page heading already names the list; the section title is for screen readers only. */
  hideTitle?: boolean;
  /** Offers a way back to the picks when the list is empty. */
  linkTonight?: boolean;
  children(e: ListEntry): ReactNode;
}) {
  const headingId = `${testId}-title`;
  const EmptyIcon = EMPTY_ICON[testId];
  return (
    <section className="list-section" aria-labelledby={headingId} data-testid={testId}>
      <div className="list-head">
        <h2 className={hideTitle ? 'visually-hidden' : 'section-title'} id={headingId}>
          {title}
        </h2>
        <p className="note">{t.lists.count(count)}</p>
      </div>
      {lead && <p className="help">{lead}</p>}
      {entries.length === 0 ? (
        <div className="state">
          <EmptyIcon className="state-icon" aria-hidden="true" />
          <p>{empty}</p>
          {linkTonight && (
            <Link className="button button-ghost" href="/">
              {t.lists.toTonight}
            </Link>
          )}
        </div>
      ) : (
        <ul className="film-rows">
          {entries.map((e) => (
            <li key={e.film.id} className="film-row" data-testid="list-film">
              <FilmCover film={e.film} variant="thumb" />
              <div className="film-row-text">
                <h3 className="film-row-title">{e.film.title}</h3>
                <p className="film-row-meta">
                  {[e.film.year, e.film.runtimeMin != null ? t.card.minutes(e.film.runtimeMin) : null, ...e.film.genres.slice(0, 2).map(genreLabel)].filter((x) => x != null).join(' · ')}
                </p>
              </div>
              {actions(e)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type SeriesEntryData = ProfileListsData['series'][number];

/** The watched series on the history screen: progress, a rating select and "Remove". */
function SeriesSection({ entries, busy, change }: { entries: readonly SeriesEntryData[]; busy: string | null; change(id: string, action: () => Promise<unknown>, done: string): Promise<void> }) {
  return (
    <section className="list-section" aria-labelledby="series-title" data-testid="history-series">
      <div className="list-head">
        <h2 className="section-title" id="series-title">
          {t.lists.seriesTitle}
        </h2>
        <p className="note">{t.lists.seriesCount(entries.length)}</p>
      </div>
      <p className="help">{t.lists.seriesLead}</p>
      {entries.length === 0 ? (
        <div className="state">
          <Layers className="state-icon" aria-hidden="true" />
          <p>{t.lists.seriesEmpty}</p>
          <Link className="button button-ghost" href="/search">
            {t.search.open}
          </Link>
        </div>
      ) : (
        <ul className="film-rows">
          {entries.map((e) => {
            const s = e.series;
            const progress = e.full ? t.series.full : t.series.progressSeasons(e.seasonsSeen ?? 1, s.seasons);
            return (
              <li key={s.id} className="film-row" data-testid="list-series">
                <FilmCover film={seriesCover(s)} variant="thumb" />
                <div className="film-row-text">
                  <h3 className="film-row-title">{s.title}</h3>
                  <p className="film-row-meta">{seriesMeta(s).slice(0, 2).join(' · ')}</p>
                </div>
                <div className="row-actions">
                  <span className={e.full ? 'badge badge-love' : 'badge'}>{progress}</span>
                  <label className="visually-hidden" htmlFor={`rating-${s.id}`}>
                    {t.lists.ratingLabel(s.title)}
                  </label>
                  <select
                    id={`rating-${s.id}`}
                    className="select"
                    value={e.rating ?? ''}
                    disabled={busy === s.id}
                    onChange={(ev) => void change(s.id, () => putWatch({ seriesId: s.id, rating: ev.target.value ? Number(ev.target.value) : null }), t.lists.saved)}
                    data-testid="series-rating-select"
                  >
                    <option value="">{t.lists.noRating}</option>
                    {RATINGS.map((n) => (
                      <option key={n} value={n}>
                        {t.lists.rating(n)}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="button button-ghost button-small" disabled={busy === s.id} aria-label={t.lists.removeLabel(s.title)} onClick={() => void change(s.id, () => deleteWatch(s.id), t.series.unmarked(s.title))}>
                    {t.lists.remove}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
