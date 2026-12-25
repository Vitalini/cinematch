'use client';

import { ArrowDownUp, Bookmark, ChevronDown, Eye, History } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import { seriesLevel, type RatingLevel } from '../server/rating.ts';
import { api, isAbort } from './api-client.ts';
import { fetchLists, removeFromList, sendReaction, type ListEntry, type ProfileListsData } from './feedback-client.ts';
import { filmFacts, titleAndYear } from './film-label.ts';
import { FilmDetail } from './FilmDetail.tsx';
import { FilmRow } from './FilmRow.tsx';
import { Marked, type CardMessage } from './InlineMessage.tsx';
import { byMonth, inOrder, LIST_ORDERS, type ListOrder } from './list-view.ts';
import { LOAD_LIMIT_MS, LOAD_SLOW_MS, LoadError, loadErrorText, SlowNote, useSlow } from './LoadState.tsx';
import { LEVEL_ICONS, RatingChoice } from './RatingChoice.tsx';
import { deleteWatch, putWatch, seriesRatingBody } from './SeriesCard.tsx';
import { noteRating } from './tonight-session.ts';
import { storedRating, useRatings } from './useRatings.ts';
import { useRowChanges, type RowChanges } from './useRowChanges.tsx';

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; lists: ProfileListsData; marked: number };
export type ListView = 'saved' | 'history';

const isEmpty = (l: ProfileListsData) => Object.values(l).every((x) => x.length === 0);
/** The lists and the number of rated films. */
const loadAll = async (signal?: AbortSignal): Promise<Load> => {
  const [lists, profile] = await Promise.all([fetchLists(signal, LOAD_LIMIT_MS), api<{ marked: number }>('/api/v1/profile', { signal, timeoutMs: LOAD_LIMIT_MS })]);
  return { status: 'ready', lists, marked: profile.marked };
};

/**
 * One view of My list: the saved films, or the History of ratings with the "Not this" films at its
 * end. Every change is saved at once. A film that leaves the view keeps its row, with Undo, until the
 * next visit, so the rows never move under a tap.
 */
export function ProfileLists({ view }: { view: ListView }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const slow = useSlow(load.status === 'loading' ? load : null, LOAD_SLOW_MS);

  useEffect(() => {
    const ctrl = new AbortController();
    loadAll(ctrl.signal)
      .then(setLoad)
      .catch((err) => !isAbort(err) && setLoad({ status: 'error', message: loadErrorText(err, t.lists.error) }));
    return () => ctrl.abort();
  }, [attempt]);

  if (load.status === 'loading')
    return (
      <div role="status" data-loading>
        <p className="note">{t.lists.loading}</p>
        {slow && <SlowNote />}
        {view === 'saved' ? (
          <div className="film-rows film-rows-scenes" aria-hidden="true">
            {[0, 1].map((i) => (
              <div key={i} className="film-row-skeleton skeleton-block" />
            ))}
          </div>
        ) : (
          [0, 1, 2].map((i) => (
            <div key={i} className="film-row skeleton" aria-hidden="true">
              <div className="skeleton-line" />
              <div className="skeleton-line short" />
            </div>
          ))
        )}
      </div>
    );
  if (load.status === 'error')
    return (
      <LoadError
        testId="lists-error"
        message={load.message}
        onRetry={() => {
          setLoad({ status: 'loading' });
          setAttempt((a) => a + 1);
        }}
      />
    );
  if (isEmpty(load.lists) && load.marked === 0)
    return (
      <div className="state" data-testid="no-profile">
        <Bookmark className="state-icon" aria-hidden="true" />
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
    );
  return view === 'saved' ? <Saved lists={load.lists} /> : <HistoryView lists={load.lists} />;
}

function EmptyView({ icon: Icon, text, action, href }: { icon: typeof Bookmark; text: string; action: string; href: string }) {
  return (
    <div className="state">
      <Icon className="state-icon" aria-hidden="true" />
      <p>{text}</p>
      <Link className="button" href={href}>
        {action}
      </Link>
    </div>
  );
}

function Saved({ lists: { watchlist: films, history } }: { lists: ProfileListsData }) {
  const [order, setOrder] = useState<ListOrder>('newest');
  const changes = useRowChanges();
  const requests = new Map(films.map((e) => [e.film.id, e.requestId]));
  const stored = new Map(history.map((e) => [e.film.id, storedRating(e.kind, e.rating)]));
  const ratings = useRatings({
    say: changes.say,
    requestIdOf: (id) => requests.get(id),
    onChanged: (id, from, to, listEnded) => {
      noteRating(id, from, to);
      // A film marked as seen keeps its row while its ratings are open.
      changes.mark(id, listEnded && to?.kind !== 'watched');
    },
    savedText: t.lists.moved,
  });

  return (
    <section className="lists" aria-labelledby="saved-title" data-testid="watchlist">
      <h2 className="visually-hidden" id="saved-title">
        {t.lists.views.saved}
      </h2>
      {films.length === 0 ? (
        <EmptyView icon={Bookmark} text={t.lists.savedEmpty} action={t.lists.toTonight} href="/" />
      ) : (
        <>
          <div className="lists-head">
            <p data-testid="saved-count">{t.lists.count(films.filter((e) => !changes.gone.has(e.film.id) && !ratings.listEnded(e.film.id)).length)}</p>
            <span className="lists-order">
              <ArrowDownUp className="icon" aria-hidden="true" />
              <select className="select" aria-label={t.lists.orderLabel} value={order} onChange={(e) => setOrder(e.target.value as ListOrder)}>
                {LIST_ORDERS.map((o) => (
                  <option key={o} value={o}>
                    {t.lists.orders[o]}
                  </option>
                ))}
              </select>
            </span>
          </div>
          <ul className="film-rows film-rows-scenes">
            {inOrder(films, order).map((e) => (
              <SavedRow
                key={e.film.id}
                entry={e}
                level={ratings.levelOf(e.film.id, stored.get(e.film.id))}
                seen={ratings.seen(e.film.id, stored.get(e.film.id))}
                ended={ratings.listEnded(e.film.id)}
                onSeen={() => void ratings.see(e.film, null, true)}
                onRate={(level) => void ratings.rate(e.film, level, stored.get(e.film.id), true)}
                onRemove={() =>
                  changes.leave(
                    e.film.id,
                    t.lists.removed,
                    () => removeFromList(e.film.id, 'watchlist'),
                    () => sendReaction(e.film.id, 'watchlist', { requestId: e.requestId }),
                  )
                }
                {...changes.row(e.film.id)}
              />
            ))}
          </ul>
          <p className="note">{t.lists.savedHint}</p>
        </>
      )}
      {changes.status}
    </section>
  );
}

type RowState = { message?: CardMessage; gone: boolean };

/**
 * A saved film. "Seen it" opens the ratings and marks a film that has no such mark, which ends its
 * list mark (`ended`): the row stays while the ratings are open, and leaves when they close.
 */
function SavedRow({
  entry,
  level,
  seen,
  ended,
  onSeen,
  onRate,
  onRemove,
  message,
  gone,
}: RowState & { entry: ListEntry; level: RatingLevel | null; seen: boolean; ended: boolean; onSeen(): void; onRate(level: RatingLevel | null): void; onRemove(): void }) {
  const { film, why, whyTitle } = entry;
  const [panel, setPanel] = useState<'detail' | 'rating' | null>(null);
  const rating = useRef<HTMLDivElement>(null);
  const toggle = (to: 'detail' | 'rating') => setPanel((now) => (now === to ? null : to));
  const see = () => {
    toggle('rating');
    if (!seen) onSeen();
  };
  // The rating control opens for the next key, not only for the next tap.
  useEffect(() => {
    if (panel === 'rating') rating.current?.querySelector<HTMLElement>('[role="radio"]')?.focus();
  }, [panel]);
  // A film brought back shows its reason again, not the control that moved it; one that is seen and not rated shows the ratings.
  useEffect(() => {
    if (seen && ended && !gone) setPanel('rating');
    else if (gone || !seen) setPanel(null);
    // Only a change of the marks moves the panel: a tap closes it.
  }, [seen, gone]);
  const closed = ended && !level && panel !== 'rating';
  return (
    <FilmRow
      id={film.id}
      testId="list-film"
      title={film.title}
      art={film}
      scene
      facts={filmFacts(film)}
      line={why && panel !== 'rating' && <Marked text={why} mark={whyTitle} />}
      action={
        <button type="button" className="button button-small film-row-seen" aria-label={t.lists.seenLabel(film.title)} aria-expanded={panel === 'rating'} onClick={see}>
          <Eye className="icon" aria-hidden="true" />
          {t.actions.seen}
        </button>
      }
      open={panel === 'detail'}
      onOpen={() => toggle('detail')}
      message={closed && message?.tone !== 'error' ? { id: 0, ...message, text: t.lists.moved } : message}
      gone={gone || closed}
    >
      {panel === 'rating' ? (
        <div ref={rating}>
          <RatingChoice title={film.title} value={level} onChange={onRate} />
        </div>
      ) : (
        panel && (
          <FilmDetail film={film}>
            <button type="button" className="link-button film-row-remove" onClick={onRemove}>
              {t.lists.remove}
            </button>
          </FilmDetail>
        )
      )}
    </FilmRow>
  );
}

type SeriesEntryData = ProfileListsData['series'][number];

function HistoryView({ lists }: { lists: ProfileListsData }) {
  const changes = useRowChanges();
  const ratings = useRatings({
    say: changes.say,
    onChanged: (id, from, to) => {
      noteRating(id, from, to);
      changes.mark(id, to == null);
    },
    savedText: t.lists.saved,
    clearedText: t.lists.removed,
  });
  const saved = new Set(lists.watchlist.map((e) => e.film.id));
  const months = byMonth<(ListEntry & { series?: undefined }) | (SeriesEntryData & { film?: undefined })>([...lists.history, ...lists.series]);

  return (
    <section className="lists lists-history" aria-label={t.lists.views.history} data-testid="history">
      {months.length === 0 ? (
        <EmptyView icon={History} text={t.lists.historyEmpty} action={t.lists.toTaste} href="/onboarding" />
      ) : (
        <>
          {months.map(({ month, rows }) => (
            <section key={month} aria-label={month}>
              <h2 className="lists-month">{month}</h2>
              <ul className="film-rows">
                {rows.map((e) => {
                  if (e.series) return <SeriesHistoryRow key={e.series.id} entry={e} changes={changes} />;
                  const stored = storedRating(e.kind, e.rating);
                  const rate = (level: RatingLevel | null) => void ratings.rate(e.film, level, stored, saved.has(e.film.id));
                  return (
                    <HistoryRow
                      key={e.film.id}
                      id={e.film.id}
                      testId="list-film"
                      title={titleAndYear(e.film)}
                      facts={t.lists.day(e.at)}
                      level={ratings.levelOf(e.film.id, stored)}
                      seen={ratings.seen(e.film.id, stored)}
                      onRate={rate}
                      removeText={ratings.levelOf(e.film.id, stored) ? t.lists.removeRating : t.lists.removeSeen}
                      onRemove={() => rate(null)}
                      {...changes.row(e.film.id)}
                    />
                  );
                })}
              </ul>
            </section>
          ))}
          <p className="note">{t.lists.historyHint}</p>
        </>
      )}
      {lists.not_this.length > 0 && <NotThis films={lists.not_this} changes={changes} />}
      {changes.status}
    </section>
  );
}

function HistoryRow({ level, seen = false, onRate, onRemove, removeText, ...row }: RowState & { id: string; testId: string; title: string; facts: string; level: RatingLevel | null; seen?: boolean; onRate(level: RatingLevel | null): void; onRemove(): void; removeText: string }) {
  const [open, setOpen] = useState(false);
  const Icon = level ? LEVEL_ICONS[level] : seen && Eye;
  return (
    <FilmRow
      {...row}
      end={
        <>
          {Icon && (
            <span className="film-row-rating" data-testid="row-rating">
              <Icon className="icon" aria-hidden="true" />
              {level ? t.rating[level] : t.rating.unrated}
            </span>
          )}
          <ChevronDown className="icon film-row-chevron" aria-hidden="true" />
        </>
      }
      open={open}
      onOpen={() => setOpen((o) => !o)}
    >
      {open && (
        <>
          <RatingChoice title={row.title} value={level} onChange={onRate} />
          <button type="button" className="link-button film-row-remove" onClick={onRemove}>
            {removeText}
          </button>
        </>
      )}
    </FilmRow>
  );
}

/** A series among the months: its seasons stand beside the date, and it leaves with them. */
function SeriesHistoryRow({ entry, changes }: { entry: SeriesEntryData; changes: RowChanges }) {
  const { series: s, seasonsSeen, full } = entry;
  const [rating, setRating] = useState(entry.rating);
  const progress = full ? t.series.full : t.series.progressSeasons(seasonsSeen ?? 1, s.seasons);
  const rate = (level: RatingLevel | null) => {
    const body = seriesRatingBody(s.id, level);
    void changes.change(s.id, t.lists.saved, { save: () => putWatch(body), show: () => setRating(body.rating) }, { save: () => putWatch({ seriesId: s.id, rating }), show: () => setRating(rating) });
  };
  return (
    <HistoryRow
      id={s.id}
      testId="list-series"
      title={s.title}
      facts={`${t.lists.day(entry.at)} · ${progress}`}
      level={seriesLevel(rating)}
      onRate={rate}
      removeText={t.lists.removeSeen}
      onRemove={() =>
        changes.leave(
          s.id,
          t.lists.removed,
          () => deleteWatch(s.id),
          () => putWatch({ seriesId: s.id, seasonsSeen: full ? 'full' : (seasonsSeen ?? 1), rating }),
        )
      }
      {...changes.row(s.id)}
    />
  );
}

/** The films sent away with "Not this", closed until asked for. */
function NotThis({ films, changes }: { films: readonly ListEntry[]; changes: RowChanges }) {
  return (
    <details className="lists-more" data-testid="not-this">
      <summary>
        {t.lists.notThisTitle}
        <ChevronDown className="icon film-row-chevron" aria-hidden="true" />
      </summary>
      <p className="note">{t.lists.notThisLead}</p>
      <ul className="film-rows film-rows-crops">
        {films.map(({ film }) => (
          <FilmRow
            key={film.id}
            id={film.id}
            testId="list-film"
            title={film.title}
            art={film}
            facts={filmFacts(film)}
            action={
              <button
                type="button"
                className="button button-ghost button-small film-row-action"
                aria-label={t.lists.showAgainLabel(film.title)}
                onClick={() =>
                  changes.leave(
                    film.id,
                    t.lists.shownAgain,
                    () => removeFromList(film.id, 'not_this'),
                    () => sendReaction(film.id, 'not_this'),
                  )
                }
              >
                {t.lists.showAgain}
              </button>
            }
            {...changes.row(film.id)}
          />
        ))}
      </ul>
    </details>
  );
}
