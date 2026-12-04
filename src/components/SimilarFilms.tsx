'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { Company } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { api, isAbort } from './api-client.ts';
import { FilmCover } from './FilmCover.tsx';
import { titleAndYear } from './film-label.ts';
import { PICKS_K } from './pick-chain.ts';
import { PickList } from './PickList.tsx';
import { RadioGroup } from './RadioGroup.tsx';
import { SeedModifiers, type OfferedModifier } from './SeedModifiers.tsx';
import { UnderstoodChips } from './UnderstoodChips.tsx';
import { usePicks } from './usePicks.ts';

const COMPANIES: Company[] = ['solo', 'couple', 'kids'];
/** `closest`: no title is the query or starts with it, so the suggestions are only the closest titles. */
type Suggest = { status: 'idle' } | { status: 'loading' } | { status: 'done'; query: string; films: FilmView[]; closest: boolean } | { status: 'error' };

/** "Like a film": pick a seed by title, add modifiers, get five films close to it. */
export function SimilarFilms() {
  const [seed, setSeed] = useState<FilmView | null>(null);
  const [modifiers, setModifiers] = useState<OfferedModifier[]>([]);
  const [company, setCompany] = useState<Company>('solo');
  const { view, run, more, restart, refresh, replace, restore, clear } = usePicks();
  const resultsRef = useRef<HTMLHeadingElement>(null);

  const ask = (film: FilmView, mods: readonly OfferedModifier[], co: Company) => void run({ seed: { filmId: film.id, modifiers: [...mods].sort() }, company: co, k: PICKS_K });
  const choose = (film: FilmView) => {
    setSeed(film);
    ask(film, modifiers, company);
    if (window.matchMedia('(max-width: 999px)').matches) requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  /** The picks and modifiers belong to the film they were made for: a new film starts without them. */
  const changeFilm = () => {
    setSeed(null);
    setModifiers([]);
    clear();
  };
  const changeModifiers = (next: OfferedModifier[]) => {
    setModifiers(next);
    if (seed) ask(seed, next, company);
  };
  const changeCompany = (co: Company) => {
    setCompany(co);
    if (seed) ask(seed, modifiers, co);
  };

  return (
    <div className="tonight">
      <div className="controls panel">
        {seed ? (
          <div className="seed-chosen" data-testid="seed-chosen">
            <FilmCover film={seed} variant="thumb" />
            <div className="seed-text">
              <p className="field-label">{t.similar.chosen}</p>
              <p className="seed-title">{titleAndYear(seed)}</p>
            </div>
            <button type="button" className="button button-ghost button-small" onClick={changeFilm}>
              {t.similar.change}
            </button>
          </div>
        ) : (
          <SeedSearch onChoose={choose} />
        )}
        <SeedModifiers value={modifiers} onChange={changeModifiers} />
        <RadioGroup legend={t.company.legend} value={company} onChange={changeCompany} options={COMPANIES.map((c) => ({ value: c, label: t.company[c] }))} />
      </div>

      <section className="results" aria-labelledby="similar-results-title" aria-busy={view.status === 'loading'}>
        <div className="results-head">
          <h2 className="section-title" id="similar-results-title" ref={resultsRef} tabIndex={-1}>
            {t.similar.resultsTitle}
          </h2>
          {view.status === 'done' && <UnderstoodChips understood={view.data.understood} />}
        </div>
        <PickList view={view} idle={t.similar.idle} onRefresh={refresh} onMore={more} onRestart={restart} onReplace={replace} onRestore={restore} />
      </section>
    </div>
  );
}

/** A title combobox: suggestions from the catalog as you type, arrow keys to move, Enter to choose. */
function SeedSearch({ onChoose }: { onChoose(film: FilmView): void }) {
  const id = useId();
  const listId = `${id}-list`;
  const [q, setQ] = useState('');
  const [suggest, setSuggest] = useState<Suggest>({ status: 'idle' });
  const [active, setActive] = useState(-1);
  const [attempt, setAttempt] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setSuggest({ status: 'idle' });
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setSuggest({ status: 'loading' });
      api<{ films: FilmView[]; closest: boolean }>(`/api/v1/films/search?q=${encodeURIComponent(query)}`, { signal: ctrl.signal })
        .then((r) => {
          setSuggest({ status: 'done', query, films: r.films, closest: r.closest });
          setActive(r.films.length ? 0 : -1);
        })
        .catch((err) => !isAbort(err) && setSuggest({ status: 'error' }));
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, attempt]);

  const films = suggest.status === 'done' ? suggest.films : [];
  const open = suggest.status !== 'idle';
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && films.length) {
      e.preventDefault();
      setActive((a) => (a + 1) % films.length);
    } else if (e.key === 'ArrowUp' && films.length) {
      e.preventDefault();
      setActive((a) => (a <= 0 ? films.length - 1 : a - 1));
    } else if (e.key === 'Enter' && films[active]) {
      e.preventDefault();
      onChoose(films[active]);
    } else if (e.key === 'Escape') {
      setQ('');
    }
  };

  return (
    <div className="search">
      <label className="field-label" htmlFor={id}>
        {t.similar.searchLabel}
      </label>
      <input
        id={id}
        ref={input}
        className="search-input"
        type="text"
        role="combobox"
        aria-expanded={open && films.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={films[active] ? `${listId}-${films[active].id}` : undefined}
        aria-describedby={`${id}-help`}
        value={q}
        placeholder={t.similar.searchPlaceholder}
        autoComplete="off"
        maxLength={100}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKey}
      />
      <p className="help" id={`${id}-help`}>
        {t.similar.searchHelp}
      </p>
      <div aria-live="polite">
        {suggest.status === 'loading' && <p className="note">{t.similar.searching}</p>}
        {suggest.status === 'error' && (
          <p className="note" role="alert">
            {t.similar.searchError}{' '}
            <button type="button" className="link-button" onClick={() => setAttempt((a) => a + 1)}>
              {t.tonight.retry}
            </button>
          </p>
        )}
        {suggest.status === 'done' && films.length === 0 && <p className="note">{t.similar.noMatch}</p>}
        {suggest.status === 'done' && suggest.closest && (
          <p className="note search-closest" data-testid="similar-closest">
            {t.search.closest(suggest.query)}
          </p>
        )}
      </div>
      <ul className="suggestions" id={listId} role="listbox" aria-label={t.similar.searchLabel} hidden={films.length === 0}>
        {films.map((f, i) => (
          <li
            key={f.id}
            id={`${listId}-${f.id}`}
            role="option"
            aria-selected={i === active}
            className="suggestion"
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChoose(f)}
          >
            <FilmCover film={f} variant="thumb" />
            <SuggestionText film={f} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A suggestion's title, and under it the year and the runtime: two films of one title tell apart by the year. */
export function SuggestionText({ film: f }: { film: FilmView }) {
  return (
    <span className="suggestion-text">
      <span className="suggestion-title">{f.title}</span>
      <span className="suggestion-meta">{[f.year, f.runtimeMin != null ? t.card.minutes(f.runtimeMin) : null].filter((x) => x != null).join(' · ')}</span>
    </span>
  );
}
