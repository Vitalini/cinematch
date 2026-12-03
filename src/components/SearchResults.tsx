'use client';

import { Bookmark, BookmarkCheck, EyeOff, Search, SearchX, ThumbsDown } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { SearchHit } from '../server/api.ts';
import type { FilmView } from '../server/films.ts';
import { api, isAbort } from './api-client.ts';
import { LIST_OF, removeFromList, sendReaction } from './feedback-client.ts';
import { FilmCard } from './FilmCard.tsx';
import { savedText, type PickReaction } from './PickList.tsx';
import { RatingChoice } from './RatingChoice.tsx';
import { SeriesCard } from './SeriesCard.tsx';
import { Toast, toastOf, type ToastMessage } from './Toast.tsx';
import { storedRating, useRatings } from './useRatings.ts';

type FilmHit = Extract<SearchHit, { kind: 'film' }>;
/** `closest`: no title is the query or starts with it, so the results are only the closest titles. */
type Load = { status: 'idle' } | { status: 'loading' } | { status: 'error' } | { status: 'done'; query: string; results: SearchHit[]; closest: boolean };

const DEBOUNCE_MS = 200;
const MIN_QUERY = 2;

const loadOf = (query: string, results: SearchHit[], closest: boolean): Load => (query.length < MIN_QUERY ? { status: 'idle' } : { status: 'done', query, results, closest });

/** Why a result is there when its title did not match: the person it came through. */
function reasonOf(hit: SearchHit): string[] {
  if (!hit.via) return [];
  return [hit.via.role === 'director' ? t.search.directedBy(hit.via.name) : t.search.with(hit.via.name)];
}

/**
 * The search screen: a field that searches as you type and keeps the address in step, and the
 * results as film cards with the pick actions and the rating, and series cards with the watch
 * mark and the rating. The first results come from the server. Results with no exact or starting
 * title match say they are only the closest titles.
 */
export function SearchResults({ initialQuery, initialResults, initialClosest }: { initialQuery: string; initialResults: SearchHit[]; initialClosest: boolean }) {
  const id = useId();
  const [q, setQ] = useState(initialQuery);
  const [load, setLoad] = useState<Load>(loadOf(initialQuery, initialResults, initialClosest));
  const [listed, setListed] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const ratings = useRatings({ say: setToast });

  // A search sent from the header while this page is open arrives as a new query from the server.
  useEffect(() => {
    setQ(initialQuery);
    setLoad(loadOf(initialQuery, initialResults, initialClosest));
  }, [initialQuery, initialResults, initialClosest]);

  const query = q.trim();
  useEffect(() => {
    if (load.status === 'done' && load.query === query) return;
    window.history.replaceState(null, '', query ? `/search?q=${encodeURIComponent(query)}` : '/search');
    if (query.length < MIN_QUERY) {
      setLoad({ status: 'idle' });
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setLoad({ status: 'loading' });
      api<{ query: string; results: SearchHit[]; closest: boolean }>(`/api/v1/search?q=${encodeURIComponent(query)}`, { signal: ctrl.signal })
        .then((r) => setLoad({ status: 'done', query, results: r.results, closest: r.closest }))
        .catch((err) => !isAbort(err) && setLoad({ status: 'error' }));
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
    // `load` is read only to skip a query that is already shown, so it is not a dependency.
  }, [query]);

  const onList = (hit: FilmHit) => listed.get(hit.film.id) ?? hit.state.onList;
  const react = async (film: FilmView, kind: PickReaction, on: boolean) => {
    setBusy(film.id);
    try {
      if (kind === 'watchlist' && !on) {
        await removeFromList(film.id, 'watchlist');
        setListed((m) => new Map(m).set(film.id, false));
        setToast(toastOf({ text: t.actions.removed(film.title) }));
        return;
      }
      await sendReaction(film.id, kind);
      if (kind === 'watchlist') setListed((m) => new Map(m).set(film.id, true));
      if (kind === 'hide') setGone((s) => new Set(s).add(film.id));
      setToast(
        toastOf({
          text: savedText(kind, film.title, false),
          onUndo: () =>
            void removeFromList(film.id, LIST_OF[kind]).then(() => {
              if (kind === 'watchlist') setListed((m) => new Map(m).set(film.id, false));
              if (kind === 'hide') setGone((s) => new Set([...s].filter((x) => x !== film.id)));
              setToast(toastOf({ text: t.actions.undoneOnly }));
            }),
        }),
      );
    } catch {
      setToast(toastOf({ text: t.actions.failed, tone: 'error' }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="search-screen">
      <form className="search-page-form" role="search" action="/search" onSubmit={(e) => e.preventDefault()}>
        <label className="field-label" htmlFor={id}>
          {t.search.fieldLabel}
        </label>
        <div className="search-field">
          <Search className="icon search-field-icon" aria-hidden="true" />
          <input id={id} name="q" className="search-input" type="search" value={q} placeholder={t.search.placeholder} autoComplete="off" autoFocus={!initialQuery} onChange={(e) => setQ(e.target.value)} />
        </div>
      </form>

      <div className="search-output">
        {/* Only the status lines are announced, not every card of a new result list. */}
        <div aria-live="polite">
          {load.status === 'idle' && <p className="note">{t.search.idle}</p>}
          {load.status === 'loading' && <p className="note">{t.search.loading}</p>}
          {load.status === 'done' && load.results.length === 0 && (
            <div className="state" data-testid="search-empty">
              <SearchX className="state-icon" aria-hidden="true" />
              <p>{t.search.empty(load.query)}</p>
            </div>
          )}
          {load.status === 'done' &&
            load.results.length > 0 &&
            (load.closest ? (
              <p className="note search-count" data-testid="search-closest">
                {t.search.closest(load.query)}
              </p>
            ) : (
              <p className="note search-count">{t.search.count(load.results.length, load.query)}</p>
            ))}
        </div>
        {load.status === 'error' && (
          <div className="state state-error" role="alert">
            <p>{t.search.error}</p>
          </div>
        )}
        {load.status === 'done' && load.results.length > 0 && (
          <>
            <ul className="card-list search-list" aria-label={t.search.title}>
              {load.results.map((hit) => {
                if (hit.kind === 'series')
                  return (
                    <li key={hit.series.id}>
                      <SeriesCard series={hit.series} initial={hit.state} say={setToast} />
                    </li>
                  );
                const { film } = hit;
                if (gone.has(film.id)) return null;
                const isBusy = busy === film.id;
                const listedNow = onList(hit);
                const stored = storedRating(hit.state.seenKind, hit.state.rating);
                return (
                  <li key={film.id}>
                    <FilmCard film={film} reasons={reasonOf(hit)}>
                      <div className="card-actions" role="group" aria-label={t.actions.group(film.title)}>
                        <button type="button" className="action action-primary" aria-pressed={listedNow} disabled={isBusy} onClick={() => void react(film, 'watchlist', !listedNow)} data-action="watchlist">
                          {listedNow ? <BookmarkCheck className="icon" aria-hidden="true" /> : <Bookmark className="icon" aria-hidden="true" />}
                          <span>{listedNow ? t.actions.onList : t.actions.watchlist}</span>
                        </button>
                        <button type="button" className="action action-quiet" disabled={isBusy} onClick={() => void react(film, 'not_this', true)} data-action="not_this">
                          <ThumbsDown className="icon" aria-hidden="true" />
                          <span>{t.actions.notThis}</span>
                        </button>
                        <button type="button" className="action action-quiet" disabled={isBusy} onClick={() => void react(film, 'hide', true)} data-action="hide">
                          <EyeOff className="icon" aria-hidden="true" />
                          <span>{t.actions.hide}</span>
                        </button>
                        <RatingChoice
                          title={film.title}
                          value={ratings.levelOf(film.id, stored)}
                          prompt={t.rating.prompt}
                          onChange={(level) => void ratings.rate(film, level, stored)}
                        />
                      </div>
                    </FilmCard>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      <Toast message={toast} onClose={closeToast} />
    </div>
  );
}
