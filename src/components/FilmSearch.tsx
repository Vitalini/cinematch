'use client';

import { useEffect, useId, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { api, isAbort } from './api-client.ts';
import { FilmCover } from './FilmCover.tsx';

interface FilmSearchProps {
  label: string;
  /** Keep the label on a phone too; by default only wider screens show it. */
  labelShown?: boolean;
  placeholder: string;
  /** The visible word on a result's button, and its accessible name for a title. */
  action: string;
  actionLabel(title: string): string;
  /** The word on the button of a film already picked. */
  doneLabel: string;
  isPicked(id: string): boolean;
  /** No more films can be picked: every other button is off. */
  full?: boolean;
  onPick(film: FilmView): void;
  testIds?: { input: string; add: string };
}

/** Searches the catalog by title as you type; each result has one button that picks the film. */
export function FilmSearch({ label, labelShown, placeholder, action, actionLabel, doneLabel, isPicked, full, onPick, testIds }: FilmSearchProps) {
  const id = useId();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<FilmView[] | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setFound(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      api<{ films: FilmView[] }>(`/api/v1/films/search?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal })
        .then((r) => setFound(r.films))
        .catch((err) => !isAbort(err) && setFound([]));
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);

  return (
    <div className="search">
      <label className={labelShown ? 'field-label' : 'field-label visually-hidden-narrow'} htmlFor={id}>
        {label}
      </label>
      {/* Results come as you type; Enter must not send a form around the search (About you would save and close). */}
      <input
        id={id}
        className="search-input"
        type="search"
        value={q}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        data-testid={testIds?.input}
      />
      {found && (
        <ul className="search-results" aria-live="polite">
          {found.length === 0 && <li>{t.onboarding.searchEmpty}</li>}
          {found.map((f) => {
            const picked = isPicked(f.id);
            return (
              <li key={f.id}>
                <FilmCover film={f} variant="thumb" />
                <span className="search-result-title">{[f.title, f.year].filter(Boolean).join(' · ')}</span>
                <button type="button" className="button button-ghost button-small" disabled={picked || full} aria-label={actionLabel(f.title)} onClick={() => onPick(f)} data-testid={testIds?.add}>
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
