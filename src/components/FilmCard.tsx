import type { ReactNode } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { FilmCover } from './FilmCover.tsx';

/**
 * A film card: the cover (generated art, or the TMDB poster with the optional enrichment), then
 * the reason as a pull quote, the other reasons and the Wikipedia lead. The generated cover sets
 * the title for the eye; the heading names the card for assistive tech and shows beside a poster.
 * `children` render at the foot of the card: the reaction buttons. A card with no `index` (a search
 * result) has no pick number.
 */
export function FilmCard({ film, reasons, index, children }: { film: FilmView; reasons: readonly string[]; index?: number; children?: ReactNode }) {
  const [why, ...more] = reasons;
  const titleId = `film-${film.id}`;
  const tmdb = film.tmdb;
  const meta = [film.year, film.runtimeMin != null ? t.card.minutes(film.runtimeMin) : t.card.unknownRuntime].filter((x) => x != null).join(' · ');
  return (
    <article className={tmdb?.posterUrl ? 'card has-poster' : 'card'} aria-labelledby={titleId} data-testid="film-card">
      <div className="card-poster" data-testid="film-poster">
        <FilmCover film={film} variant="card" />
      </div>
      <div className="card-body">
        <div className="card-head">
          {index != null && (
            <p className="card-kicker" aria-hidden="true">
              <span className="card-index">{String(index + 1).padStart(2, '0')}</span>
              {index === 0 && <span>{t.card.firstPick}</span>}
            </p>
          )}
          <h3 className="card-title" id={titleId}>
            {film.title}
          </h3>
          <p className="card-meta">{meta}</p>
          <ul className="card-genres" aria-label={t.card.genres}>
            {film.genres.slice(0, 3).map((g) => (
              <li key={g}>{genreLabel(g)}</li>
            ))}
          </ul>
        </div>
        {why && (
          <p className="card-why" data-testid="film-why">
            <span className="visually-hidden">{t.card.why}</span>
            {why}
          </p>
        )}
        {more.length > 0 && (
          <ul className="card-reasons">
            {more.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
        {film.excerpt && <p className="card-excerpt">{film.excerpt}</p>}
        {film.wikipediaUrl && (
          <p className="card-source">
            <a href={film.wikipediaUrl} target="_blank" rel="noopener noreferrer" aria-label={t.card.wikipediaLink(film.title)}>
              {t.card.fromWikipedia}
            </a>
          </p>
        )}
        {tmdb && (
          <p className="card-tmdb" data-testid="tmdb-credit">
            {tmdb.voteAverage != null && (tmdb.voteCount ?? 0) > 0 && <span className="card-tmdb-rating">{t.card.tmdbRating(tmdb.voteAverage)}</span>}
            <span className="card-tmdb-credit">
              <img src="/tmdb-logo.svg" alt={t.card.tmdbLogoAlt} className="tmdb-logo-small" />
              {t.card.tmdbCredit}
            </span>
          </p>
        )}
        {children}
      </div>
    </article>
  );
}

export function FilmCardSkeleton() {
  return (
    <div className="card skeleton" aria-hidden="true">
      <div className="card-poster">
        <div className="cover cover-card skeleton-block" />
      </div>
      <div className="card-body">
        <div className="skeleton-line short" />
        <div className="skeleton-line" />
        <div className="skeleton-line" />
        <div className="skeleton-line short" />
      </div>
    </div>
  );
}
