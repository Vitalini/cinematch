'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { api, isAbort } from './api-client.ts';
import { FilmCover } from './FilmCover.tsx';
import { titleAndYear } from './film-label.ts';

interface FilmSearchProps {
  label: string;
  placeholder: string;
  /** The visible word on a result's button, and its accessible name for a title. */
  action: string;
  actionLabel(title: string): string;
  /** The word on the button of a film already picked. */
  doneLabel: string;
  isPicked(id: string): boolean;
  /** The word on a button inside the field that searches at once; without it the field only searches as you type. */
  find?: string;
  /** Empties the field and closes the results after a pick; the caller then moves the focus. */
  closeOnPick?: boolean;
  /** No more films can be picked: every other button is off. */
  full?: boolean;
  onPick(film: FilmView): void;
  /** Takes back the film picked last, from the status line under the field. */
  onUndo(film: FilmView): void;
  testIds?: { input: string; add: string };
}

/** What the catalog answered for a query; `closest` when no title is the query or starts with it. */
type Found = { query: string; films: FilmView[]; closest: boolean };

/**
 * Searches the catalog by title as you type; each result has one button that picks the film. With
 * no exact title it says the results are only the closest ones. A pick shows a status line with
 * Undo; the results stay, so the next film can be picked at once, unless `closeOnPick`.
 */
export function FilmSearch({ label, placeholder, action, actionLabel, doneLabel, isPicked, find, closeOnPick, full, onPick, onUndo, testIds }: FilmSearchProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [added, setAdded] = useState<FilmView | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const request = useRef<AbortController>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // New results scroll only as far as needed to clear the sticky bars (scroll-padding in base.css).
  useEffect(() => {
    if (found?.films.length) list.current?.scrollIntoView({ block: 'nearest' });
  }, [found]);

  /** Drops the search that waits or runs, and asks for the text of the field now. */
  const search = useCallback((text: string) => {
    clearTimeout(timer.current);
    request.current?.abort();
    const query = text.trim();
    if (query.length < 2) return setFound(null);
    const ctrl = (request.current = new AbortController());
    api<{ films: FilmView[]; closest: boolean }>(`/api/v1/films/search?q=${encodeURIComponent(query)}`, { signal: ctrl.signal })
      .then((r) => setFound({ query, ...r }))
      .catch((err) => !isAbort(err) && setFound({ query, films: [], closest: false }));
  }, []);

  useEffect(() => {
    timer.current = setTimeout(() => search(q), q.trim().length < 2 ? 0 : 250);
    return () => {
      clearTimeout(timer.current);
      request.current?.abort();
    };
  }, [q, search]);

  const pick = (film: FilmView) => {
    onPick(film);
    setAdded(film);
    if (closeOnPick) setQ('');
  };
  const undo = (film: FilmView) => {
    onUndo(film);
    setAdded(null);
    input.current?.focus();
  };

  return (
    <div className="search">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {/* Results come as you type; Enter must not send a form around the search (About you would save and close). */}
      <div className={find ? 'text-row' : undefined}>
        <input
          id={id}
          ref={input}
          className="search-input"
          type="search"
          value={q}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (find) search(q);
          }}
          data-testid={testIds?.input}
        />
        {find && (
          <button type="button" className="button" onClick={() => search(q)}>
            {find}
          </button>
        )}
      </div>
      <AddedStatus film={added} onUndo={undo} />
      <div aria-live="polite">
        {found?.closest && (
          <p className="note search-closest" data-testid="film-search-closest">
            {t.search.closest(found.query)}
          </p>
        )}
      </div>
      {found && (
        <ul className="search-results" aria-live="polite" ref={list}>
          {found.films.length === 0 && <li>{t.onboarding.searchEmpty}</li>}
          {found.films.map((f) => {
            const picked = isPicked(f.id);
            return (
              <li key={f.id}>
                <FilmCover film={f} variant="thumb" />
                <span className="search-result-title">{titleAndYear(f)}</span>
                <button type="button" className="button button-ghost button-small" disabled={picked || full} aria-label={actionLabel(f.title)} onClick={() => pick(f)} data-testid={testIds?.add}>
                  {picked ? doneLabel : action}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The status line after a pick: the film added and its Undo. The region stays, so each pick is announced. */
export function AddedStatus({ film, onUndo }: { film: FilmView | null; onUndo(film: FilmView): void }) {
  return (
    <div className="film-search-status" role="status">
      {film && (
        <>
          <p data-testid="film-search-added">{t.filmSearch.added(film.title, film.year)}</p>
          <button type="button" className="button button-ghost button-small" aria-label={t.filmSearch.undo(film.title)} onClick={() => onUndo(film)} data-testid="film-search-undo">
            {t.actions.undo}
          </button>
        </>
      )}
    </div>
  );
}
