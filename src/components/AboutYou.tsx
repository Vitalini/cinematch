'use client';

import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ERA_IDS, INTENSITIES, WATCH_WITH } from '../engine/about.ts';
import { t } from '../i18n/index.ts';
import { EMPTY_ABOUT, MAX_LOVED_FILMS, MAX_LOVED_GENRES, type AboutYou as Answers, type GenreTheme } from '../server/about-answers.ts';
import type { FilmView } from '../server/films.ts';
import { GENRE_THEME_IDS } from '../server/theme-ids.ts';
import { api, ApiError, assertNotDeletedSince, saveFailure } from './api-client.ts';
import { birthYearError, type BirthYearError } from './birth-year.ts';
import { ChoiceChips } from './ChoiceChips.tsx';
import { rateFilm } from './feedback-client.ts';
import { FilmSearch } from './FilmSearch.tsx';
import { forgetNamedFilms } from './forget-visit.ts';
import { RadioGroup } from './RadioGroup.tsx';
import { Theatre } from './Theatre.tsx';
import { lastDeletion, markAboutAsked, rememberSummary, type Summary } from './visitor.ts';

export type AboutYouResult = 'saved' | 'skipped' | 'cancelled';
type Status = 'idle' | 'saving' | 'failed' | 'filmsFailed' | 'cookieBlocked';

const GENRES = GENRE_THEME_IDS.map((g) => ({ value: g, label: t.themes[g].label }));
const WATCH = WATCH_WITH.map((w) => ({ value: w, label: t.aboutYou.watchWith[w] }));
const ERAS = ERA_IDS.map((e) => ({ value: e, label: t.aboutYou.eras[e].label }));
const LEVELS = INTENSITIES.map((i) => ({ value: i, label: t.aboutYou.intensity[i] }));

/** The list with the value added at the end, or taken out when it is there. */
const toggled = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/**
 * The "About you" form: its own page head (the page's one `h1` while it shows), seven optional
 * questions on one scrolling screen and a sticky bar. The never genres and the eras sit behind
 * "More questions", which opens by itself when a saved answer is in it; closing it keeps the answers. The first visit (`first`) has Continue and
 * Skip; `edit` has Save and Cancel and starts from the stored answers. Continue and Save are never
 * off: they save what was answered with one PATCH, then each chosen film as a "Loved it" rating,
 * one at a time; the questions are out of reach while that runs. A failure keeps every answer on
 * screen, and the films not saved yet, so the next tap repeats the rest; Skip or Cancel after a
 * saved PATCH still counts as saved. Continue, Save and Skip mark the step as answered in this
 * browser; the answers themselves stay on the server. A year error shows only once the field is
 * left or the form is sent, never while typing. `onNewYear` runs as soon as another year is stored,
 * also when a film after it fails: what the old year showed must go then.
 */
export function AboutYou({ initial, mode, onNewYear, onDone }: { initial: { birthYear: number | null; about: Answers | null }; mode: 'first' | 'edit'; onNewYear(): void; onDone(result: AboutYouResult): void }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const yearInput = useRef<HTMLInputElement>(null);
  const [year, setYear] = useState(initial.birthYear == null ? '' : String(initial.birthYear));
  const [yearError, setYearError] = useState<BirthYearError | null>(null);
  const [answers, setAnswers] = useState<Answers>(initial.about ?? EMPTY_ABOUT);
  const [films, setFilms] = useState<FilmView[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  /** "More questions" opens by itself when a saved answer sits behind it. */
  const [more, setMore] = useState(() => (initial.about?.neverGenres.length ?? 0) + (initial.about?.eras.length ?? 0) > 0);
  /** The year on the server. */
  const [storedYear, setStoredYear] = useState(initial.birthYear);
  /** The PATCH of this form went through, so the stored answers are the ones on screen. */
  const patched = useRef(false);
  /** A save of another year ended with no clear answer. */
  const unsure = useRef(false);
  /** False once the form is gone, for example after a tab change during a save. */
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (unsure.current) onNewYear();
    };
  }, []);
  // Edit mode replaces the Taste grid in place: the reader starts at its heading.
  useEffect(() => {
    if (mode === 'edit') heading.current?.focus();
  }, [mode]);

  const { lovedGenres: loved, neverGenres: never } = answers;
  const set = <K extends keyof Answers>(key: K, value: Answers[K]) => setAnswers((a) => ({ ...a, [key]: value }));
  const saving = status === 'saving';
  /** Why the typed year cannot be saved; an empty field is a valid "no year". */
  const checkYear = () => {
    const typed = year.trim();
    return typed ? birthYearError(typed, new Date().getUTCFullYear()) : null;
  };
  const finish = (result: AboutYouResult) => {
    if (mounted.current) onDone(result);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const error = checkYear();
    if (error) {
      setYearError(error);
      yearInput.current?.focus();
      return;
    }
    const birthYear = year.trim() ? Number(year) : null;
    setStatus('saving');
    // One tap saves the answers and then the films: a deletion between them ends the rest.
    const deletion = lastDeletion();
    try {
      rememberSummary(await api<Summary>('/api/v1/profile', { method: 'PATCH', body: { birthYear, about: answers } }));
      patched.current = true;
    } catch (err) {
      setStatus(saveFailure(err));
      // No clear answer: the year may be stored. The refresh waits until the form is left, as without a network it would load the page again.
      if (birthYear !== storedYear && err instanceof ApiError && ['network', 'server_error'].includes(err.code)) {
        forgetNamedFilms();
        unsure.current = true;
      }
      return;
    }
    if (birthYear !== storedYear) {
      setStoredYear(birthYear);
      onNewYear();
    }
    for (const film of films) {
      try {
        assertNotDeletedSince(deletion);
        rememberSummary(await rateFilm(film.id, 'loved'));
        setFilms((fs) => fs.filter((f) => f.id !== film.id));
      } catch (err) {
        setStatus(saveFailure(err) === 'failed' ? 'filmsFailed' : 'cookieBlocked');
        return;
      }
    }
    markAboutAsked();
    finish('saved');
  };
  const skip = () => {
    // After a saved PATCH (only a film failed) the Taste screen must reload the stored answers.
    if (patched.current) {
      markAboutAsked();
      return finish('saved');
    }
    if (mode === 'edit') return finish('cancelled');
    markAboutAsked();
    finish('skipped');
  };

  return (
    <section className="about-step" aria-labelledby={id} data-testid="about-step" data-mode={mode}>
      <div className="hero hero-compact about-head opening">
        <Theatre strip />
        <p className="eyebrow visually-hidden-narrow">{t.aboutYou.eyebrow}</p>
        <h1 className="page-title" id={id} ref={heading} tabIndex={-1}>
          {mode === 'first' ? t.aboutYou.title : t.aboutYou.editTitle}
        </h1>
        <p className="lead">{t.aboutYou.lead}</p>
      </div>
      <form className="about-form" onSubmit={(e) => void save(e)} noValidate>
        {/* Out of reach while saving, so a tap then cannot change what is being saved. */}
        <div className="about-questions" inert={saving}>
          <div className="about-pair">
            <div className="about-year" data-testid="about-year">
              <label className="field-label" htmlFor={`${id}-year`}>
                {t.age.label}
              </label>
              <input
                id={`${id}-year`}
                ref={yearInput}
                className="text-input age-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                autoComplete="bday-year"
                placeholder={t.age.placeholder}
                value={year}
                aria-invalid={yearError != null}
                aria-describedby={yearError ? `${id}-year-error` : undefined}
                onChange={(e) => {
                  setYear(e.target.value);
                  setYearError(null);
                }}
                onBlur={() => setYearError(checkYear())}
                data-testid="about-year-input"
              />
              {yearError && (
                <p className="note note-error" id={`${id}-year-error`} data-testid="about-year-error">
                  {t.age.errors[yearError]}
                </p>
              )}
            </div>
            <ChoiceChips legend={t.aboutYou.watchWithLegend} options={WATCH} selected={answers.watchWith} onToggle={(w) => set('watchWith', toggled(answers.watchWith, w))} testId="about-watch" />
          </div>
          <ChoiceChips<GenreTheme>
            legend={t.aboutYou.lovedLegend}
            options={GENRES}
            selected={loved}
            disabled={(g) => !loved.includes(g) && (loved.length >= MAX_LOVED_GENRES || never.includes(g))}
            onToggle={(g) => set('lovedGenres', toggled(loved, g))}
            testId="about-loved"
            grid
            note={
              <span className="choice-note" aria-live="polite" data-testid="about-loved-count">
                {t.aboutYou.lovedCount(loved.length, MAX_LOVED_GENRES)}
              </span>
            }
          />
          <div className="about-more">
            <button type="button" className="filters-toggle" aria-expanded={more} aria-controls={more ? `${id}-more` : undefined} onClick={() => setMore((m) => !m)} data-testid="about-more">
              <span className="filters-text">
                <span>{t.aboutYou.more}</span>
                <span className="filters-summary">{t.aboutYou.moreHint}</span>
              </span>
              <ChevronDown className="icon filters-chevron" aria-hidden="true" />
            </button>
            {more && (
              <div className="about-more-panel" id={`${id}-more`} data-testid="about-more-panel">
                <ChoiceChips<GenreTheme> legend={t.aboutYou.neverLegend} options={GENRES} selected={never} disabled={(g) => loved.includes(g)} onToggle={(g) => set('neverGenres', toggled(never, g))} testId="about-never" grid />
                <ChoiceChips legend={t.aboutYou.erasLegend} options={ERAS} selected={answers.eras} onToggle={(e) => set('eras', toggled(answers.eras, e))} testId="about-eras" />
              </div>
            )}
          </div>
          <RadioGroup legend={t.aboutYou.intensityLegend} options={LEVELS} value={answers.intensity} onChange={(i) => set('intensity', i)} testId="about-intensity" />
          <div className="about-films" data-testid="about-films">
            {/* Another year starts the search afresh: its results are of the old one. */}
            <FilmSearch
              key={storedYear}
              label={t.aboutYou.films.label}
              placeholder={t.aboutYou.films.placeholder}
              action={t.aboutYou.films.add}
              actionLabel={t.aboutYou.films.addLabel}
              doneLabel={t.aboutYou.films.added}
              isPicked={(filmId) => films.some((f) => f.id === filmId)}
              full={films.length >= MAX_LOVED_FILMS}
              onPick={(film) => setFilms((fs) => (fs.length < MAX_LOVED_FILMS ? [...fs, film] : fs))}
              onUndo={(film) => setFilms((fs) => fs.filter((f) => f.id !== film.id))}
              testIds={{ input: 'about-film-search', add: 'about-film-add' }}
            />
            {films.length > 0 && (
              <ul className="search-results about-film-list">
                {films.map((f) => (
                  <li key={f.id} data-testid="about-film" data-film-id={f.id}>
                    <span className="search-result-title">{[f.title, f.year].filter(Boolean).join(' · ')}</span>
                    <button
                      type="button"
                      className="button button-ghost button-small"
                      aria-label={t.aboutYou.films.removeLabel(f.title)}
                      onClick={() => setFilms((fs) => fs.filter((x) => x.id !== f.id))}
                      data-testid="about-film-remove"
                    >
                      {t.aboutYou.films.remove}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="sticky-actions about-bar" data-testid="about-bar">
          <p className="note note-error about-status" role="alert" data-testid="about-status">
            {status === 'cookieBlocked' ? t.actions.cookieBlocked : status === 'failed' || status === 'filmsFailed' ? t.aboutYou[status] : ''}
          </p>
          <button type="button" className="button button-ghost" disabled={saving} onClick={skip} data-testid="about-skip">
            {mode === 'first' ? t.aboutYou.skip : t.aboutYou.cancel}
          </button>
          <button type="submit" className="button" aria-busy={saving} data-testid="about-continue">
            {saving ? t.aboutYou.saving : mode === 'first' ? t.aboutYou.continue : t.aboutYou.save}
          </button>
        </div>
      </form>
    </section>
  );
}
