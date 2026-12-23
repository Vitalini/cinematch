'use client';

import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { FilmCover } from './FilmCover.tsx';
import { cardGenre } from './film-label.ts';

/**
 * A compact film card: a small cover, the title, year (with the Fresh mark), runtime and one genre, the reason line and
 * a row of actions. "More" opens the details in place: every reason line, the plot, the sources,
 * and `details` (the rating and Hide). The heading can take the focus, for a card that replaced
 * another. A card being replaced (`replacing`) is dimmed and busy, and says so in place of its
 * reason line. A search result may have no reason line.
 */
export function FilmCard({
  film,
  why,
  reasons,
  actions,
  details,
  replacing = false,
}: {
  film: FilmView;
  why?: string;
  reasons: readonly string[];
  actions: ReactNode;
  details?: ReactNode;
  replacing?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const detailsRef = useRef<HTMLDivElement>(null);
  const toggle = () => {
    setOpen(!open);
    // Opened details scroll only as far as needed to clear the tab bar.
    if (!open) requestAnimationFrame(() => detailsRef.current?.scrollIntoView({ block: 'nearest' }));
  };
  const titleId = `film-${film.id}`;
  const detailsId = `card-details-${film.id}`;
  const tmdb = film.tmdb;
  const genre = cardGenre(film) ?? film.genres[0];
  const meta = [film.year, film.fresh ? t.card.fresh : null, film.runtimeMin != null ? t.card.minutes(film.runtimeMin) : t.card.unknownRuntime, genre ? genreLabel(genre) : null].filter((x) => x != null).join(' · ');
  return (
    <article className="card card-film" aria-labelledby={titleId} aria-busy={replacing || undefined} data-testid="film-card">
      <div className="card-main">
        <div className="card-poster" data-testid="film-poster">
          <FilmCover film={film} variant="thumb" />
        </div>
        <div className="card-text">
          <h3 className="card-title" id={titleId} tabIndex={-1}>
            {film.title}
          </h3>
          <p className="card-meta">{meta}</p>
          {replacing ? (
            <p className="card-why card-replacing" data-testid="card-replacing">
              {t.tonight.replacing}
            </p>
          ) : (
            why && (
              <p className="card-why" data-testid="film-why">
                <span className="visually-hidden">{t.card.whyIntro}</span>
                {why}
              </p>
            )
          )}
        </div>
      </div>
      <div className="card-actions" role="group" aria-label={t.actions.group(film.title)}>
        {actions}
        <button type="button" className="action action-quiet action-more" aria-expanded={open} aria-controls={detailsId} onClick={toggle} data-testid="card-more">
          <span>{open ? t.card.less : t.card.more}</span>
          <span className="visually-hidden">{t.card.aboutTitle(film.title)}</span>
          <ChevronDown className="icon" aria-hidden="true" />
        </button>
      </div>
      <div className="card-details" id={detailsId} ref={detailsRef} role="region" aria-label={t.card.moreAbout(film.title)} hidden={!open} data-testid="card-details">
        {reasons.length > 0 && (
          <div>
            <p className="card-details-label">{t.card.why}</p>
            <ul className="card-reasons">
              {reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        )}
        {film.excerpt && <p className="card-excerpt">{film.excerpt}</p>}
        {(film.wikipediaUrl || tmdb) && (
          <p className="card-source">
            {film.wikipediaUrl && (
              <a href={film.wikipediaUrl} target="_blank" rel="noopener noreferrer" aria-label={t.card.wikipediaLink(film.title)}>
                {t.card.fromWikipedia}
                <ArrowUpRight className="icon" aria-hidden="true" />
              </a>
            )}
            {tmdb && (
              <span className="card-tmdb" data-testid="tmdb-credit">
                {tmdb.voteAverage != null && (tmdb.voteCount ?? 0) > 0 && <span className="card-tmdb-rating">{t.card.tmdbRating(tmdb.voteAverage)}</span>}
                <span className="card-tmdb-credit">
                  <img src="/tmdb-logo.svg" alt={t.card.tmdbLogoAlt} className="tmdb-logo-small" />
                  {t.card.tmdbCredit}
                </span>
              </span>
            )}
          </p>
        )}
        {details}
      </div>
    </article>
  );
}

/** A card while picks load: the same frame, a cover block, three lines and the action row. */
export function FilmCardSkeleton() {
  return (
    <div className="card card-film skeleton" aria-hidden="true">
      <div className="card-main">
        <div className="cover cover-thumb skeleton-block" />
        <div className="card-text">
          <div className="skeleton-line" />
          <div className="skeleton-line short" />
          <div className="skeleton-line" />
        </div>
      </div>
      <div className="skeleton-block skeleton-bar" />
    </div>
  );
}
