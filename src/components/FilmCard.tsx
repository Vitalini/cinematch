import type { CSSProperties, ReactNode } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { genreColor } from './genre-colors.ts';

/** A typographic film card: title, year and runtime on a genre-coloured block, then the reasons. */
/** `children` render at the foot of the card: the reaction buttons. */
export function FilmCard({ film, reasons, index, children }: { film: FilmView; reasons: readonly string[]; index: number; children?: ReactNode }) {
  const [why, ...more] = reasons;
  const titleId = `film-${film.id}`;
  const meta = [film.year, film.runtimeMin != null ? t.card.minutes(film.runtimeMin) : t.card.unknownRuntime].filter((x) => x != null).join(' · ');
  return (
    <article className="card" style={{ '--genre': genreColor(film.primaryGenre) } as CSSProperties} aria-labelledby={titleId} data-testid="film-card">
      <div className="card-poster" data-testid="film-poster">
        <span className="card-index" aria-hidden="true">
          {String(index + 1).padStart(2, '0')}
        </span>
        {film.primaryGenre && <p className="card-genre-tag">{genreLabel(film.primaryGenre)}</p>}
        <h3 className="card-title" id={titleId}>
          {film.title}
        </h3>
        <p className="card-meta">{meta}</p>
      </div>
      <div className="card-body">
        <ul className="card-genres" aria-label={t.card.genres}>
          {film.genres.slice(0, 4).map((g) => (
            <li key={g}>{genreLabel(g)}</li>
          ))}
        </ul>
        <p className="card-why" data-testid="film-why">
          <span className="visually-hidden">{t.card.why}</span>
          {why}
        </p>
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
            <a href={film.wikipediaUrl} target="_blank" rel="noreferrer" aria-label={t.card.wikipediaLink(film.title)}>
              {t.card.fromWikipedia}
            </a>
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
      <div className="card-poster" />
      <div className="card-body">
        <div className="skeleton-line" />
        <div className="skeleton-line short" />
        <div className="skeleton-line" />
      </div>
    </div>
  );
}
