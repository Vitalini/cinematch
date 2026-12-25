import { ArrowRight, ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Axes } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { FeelScales } from './FeelScales.tsx';
import { filmAxes } from './title-block.ts';

export function DetailSection({ title, panel = false, children }: { title: string; panel?: boolean; children: ReactNode }) {
  return (
    <section className={panel ? 'detail-section feel-panel' : 'detail-section'}>
      <h4 className="detail-title">{title}</h4>
      {children}
    </section>
  );
}

/**
 * Everything known about one film: how it feels, why it was picked, its facts and sources, the way
 * to films like it, then `children` (the rating and Hide on a card). `reasons` are full sentences; `shownReason` is the one
 * the reader has already seen above, so it is not repeated. `lovedAxes` marks the average of the
 * loved films on the scales. A part with nothing to say is left out.
 */
export function FilmDetail({ film, reasons = [], shownReason, lovedAxes, children }: { film: FilmView; reasons?: readonly string[]; shownReason?: string; lovedAxes?: Axes; children?: ReactNode }) {
  const axes = filmAxes(film);
  const more = reasons.filter((r) => r !== shownReason);
  // TMDB data is shown only, with its credit; it never reaches the ranking.
  const tmdbRating = film.tmdb?.voteAverage != null && (film.tmdb.voteCount ?? 0) > 0 ? film.tmdb.voteAverage : null;
  const facts = [
    film.directors.length > 0 && [t.detail.director(film.directors.length), film.directors.join(', ')],
    film.criticScore != null && [t.detail.critics, t.detail.criticsValue(film.criticScore)],
    film.awardWins > 0 && [t.detail.awards, t.detail.awardsValue(film.awardWins)],
  ].filter((f) => f !== false);
  return (
    <>
      {axes && (
        <DetailSection title={t.detail.feels} panel>
          <FeelScales axes={axes} loved={lovedAxes} />
        </DetailSection>
      )}
      {more.length > 0 && (
        <DetailSection title={t.detail.why}>
          <ul className="card-reasons">
            {more.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </DetailSection>
      )}
      {(film.excerpt || facts.length > 0 || film.wikipediaUrl || tmdbRating != null) && (
        <DetailSection title={t.detail.about}>
          {film.excerpt && <p className="card-excerpt">{film.excerpt}</p>}
          {facts.length > 0 && (
            <dl className="detail-facts">
              {facts.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {film.wikipediaUrl && (
            <p className="card-source">
              <a href={film.wikipediaUrl} target="_blank" rel="noopener noreferrer" aria-label={t.card.wikipediaLink(film.title)}>
                {t.card.readMore}
                <ArrowUpRight className="icon" aria-hidden="true" />
              </a>
            </p>
          )}
          {tmdbRating != null && (
            <p className="card-tmdb" data-testid="tmdb-credit">
              <span className="card-tmdb-rating">{t.card.tmdbRating(tmdbRating)}</span>
              <span className="card-tmdb-credit">
                <img src="/tmdb-logo.svg" alt={t.card.tmdbLogoAlt} className="tmdb-logo-small" />
                {t.card.tmdbCredit}
              </span>
            </p>
          )}
        </DetailSection>
      )}
      <Link className="tap-link film-like" href={`/?like=${film.id}`} aria-label={t.detail.likeThisLabel(film.title)} data-testid="films-like-this">
        {t.detail.likeThis}
        <ArrowRight className="icon" aria-hidden="true" />
      </Link>
      {children}
    </>
  );
}
