'use client';

import { BarChart3 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { formatDuration, genreLabel, t } from '../i18n/index.ts';
import type { GenreFavourite, PersonFavourite, Ranked, Stats as StatsData } from '../server/stats.ts';
import { api, isAbort } from './api-client.ts';

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; stats: StatsData };

/** Bars as plain CSS: each bar's length is its share of the largest value, and the value is written beside it. */
const share = (n: number, max: number) => ({ '--share': max > 0 ? n / max : 0 }) as CSSProperties;

/** The Stats screen: headline numbers, then the ratings, favourites, decades and the last twelve months. */
export function Stats() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    api<StatsData>('/api/v1/stats', { signal: ctrl.signal })
      .then((stats) => setLoad({ status: 'ready', stats }))
      .catch((err) => !isAbort(err) && setLoad({ status: 'error' }));
    return () => ctrl.abort();
  }, [attempt]);

  if (load.status === 'loading')
    return (
      <div role="status">
        <p className="note">{t.stats.loading}</p>
        <div className="stat-tiles" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="stat-tile skeleton">
              <div className="skeleton-line short" />
              <div className="skeleton-line" />
            </div>
          ))}
        </div>
      </div>
    );
  if (load.status === 'error')
    return (
      <div className="state state-error" role="alert">
        <p>{t.stats.error}</p>
        <button
          type="button"
          className="button button-ghost"
          onClick={() => {
            setLoad({ status: 'loading' });
            setAttempt((a) => a + 1);
          }}
        >
          {t.tonight.retry}
        </button>
      </div>
    );

  const s = load.stats;
  if (s.seen.films + s.seen.series === 0)
    return (
      <div className="state" data-testid="stats-empty">
        <BarChart3 className="state-icon" aria-hidden="true" />
        <h2 className="state-title">{t.stats.emptyTitle}</h2>
        <p>{t.stats.empty}</p>
        <div className="banner-actions">
          <Link className="button" href="/">
            {t.stats.toTonight}
          </Link>
          <Link className="button button-ghost" href="/onboarding">
            {t.stats.toTaste}
          </Link>
        </div>
      </div>
    );

  const hours = Math.round(s.time.totalMinutes / 60);
  const hasSeries = s.seen.series > 0;
  /** "about" before a time that includes an estimated series. */
  const about = (estimated: boolean) => (estimated ? <span className="stat-about">{t.stats.about} </span> : null);
  return (
    <div className="stats" data-testid="stats">
      <dl className="stat-tiles">
        <div className="stat-tile" data-testid="stat-films">
          <dt>{hasSeries ? t.stats.titlesSeen : t.stats.films}</dt>
          <dd className="stat-value">{(s.seen.films + s.seen.series).toLocaleString('en')}</dd>
          {hasSeries && <dd className="stat-note">{t.stats.titleCounts(s.seen.films, s.seen.series)}</dd>}
        </div>
        <div className="stat-tile" data-testid="stat-time">
          <dt>{t.stats.time}</dt>
          <dd className="stat-value">
            {about(s.time.estimated)}
            {formatDuration(s.time.totalMinutes)}
          </dd>
          <dd className="stat-note">{t.stats.hoursInAll(hours)}</dd>
          {s.time.filmsMissingRuntime > 0 && <dd className="stat-note">{t.stats.missingRuntime(s.time.filmsMissingRuntime)}</dd>}
        </div>
        <div className="stat-tile" data-testid="stat-average">
          <dt>{t.stats.average}</dt>
          {s.ratings.average == null ? (
            <dd className="stat-value stat-value-quiet">{t.stats.noRatings}</dd>
          ) : (
            <>
              <dd className="stat-value">
                {s.ratings.average.toFixed(1)}
                <span className="stat-unit">{t.stats.outOf}</span>
              </dd>
              <dd className="stat-note">{t.stats.fromRated(s.ratings.rated)}</dd>
            </>
          )}
        </div>
      </dl>

      {hasSeries && (
        <section className="stats-section time-split" aria-labelledby="time-split-title" data-testid="stats-time-split">
          <h2 className="stats-section-title" id="time-split-title">
            {t.stats.timeSplitTitle}
          </h2>
          <dl className="time-split-rows">
            <div className="time-split-row" data-testid="time-films">
              <dt>{t.stats.timeFilms}</dt>
              <dd className="time-split-bar" style={share(s.time.filmMinutes, s.time.totalMinutes)} aria-hidden="true" />
              <dd className="time-split-value">{formatDuration(s.time.filmMinutes)}</dd>
            </div>
            <div className="time-split-row" data-testid="time-series">
              <dt>{t.stats.timeSeries}</dt>
              <dd className="time-split-bar" style={share(s.time.seriesMinutes, s.time.totalMinutes)} aria-hidden="true" />
              <dd className="time-split-value">
                {about(s.time.estimated)}
                {formatDuration(s.time.seriesMinutes)}
              </dd>
            </div>
            <div className="time-split-row time-split-total" data-testid="time-total">
              <dt>{t.stats.timeTotal}</dt>
              <dd className="time-split-value">
                {about(s.time.estimated)}
                {formatDuration(s.time.totalMinutes)}
              </dd>
            </div>
          </dl>
          <p className="note">{t.stats.episodesSeen(s.seen.episodes)}</p>
          {s.time.estimated && <p className="note">{t.stats.seriesEstimated}</p>}
          {s.time.seriesMissingTime > 0 && <p className="note">{t.stats.seriesMissingTime(s.time.seriesMissingTime)}</p>}
        </section>
      )}

      <div className="stats-grid">
        <Section title={t.stats.histogramTitle} testId="stats-histogram">
          <ColumnChart items={s.ratings.histogram.map((n, i) => ({ key: String(i + 1), label: String(i + 1), value: n, aria: t.stats.histogramLabel(i + 1, n) }))} />
        </Section>

        <Section title={t.stats.timelineTitle} lead={t.stats.timelineLead} testId="stats-timeline">
          <ColumnChart items={s.timeline.map((m) => ({ key: m.month, label: t.stats.month(m.month), value: m.films, aria: t.stats.barLabel(t.stats.monthLong(m.month), m.films) }))} />
          {s.timelineEarlier > 0 && <p className="note">{t.stats.timelineEarlier(s.timelineEarlier)}</p>}
        </Section>

        {s.lowData ? (
          <p className="stats-low note" data-testid="stats-low-data">
            {t.stats.lowData(s.minimums.favourites - s.seen.films - s.seen.series)}
          </p>
        ) : (
          <>
            <Section title={t.stats.genresTitle} testId="stats-genres" wide>
              <Favourites ranked={s.genres} nameOf={(g: GenreFavourite) => genreLabel(g.genre)} keyOf={(g) => g.genre} minRated={s.minimums.rated} />
            </Section>
            <Section title={t.stats.directorsTitle} testId="stats-directors">
              <Favourites ranked={s.directors} nameOf={(p: PersonFavourite) => p.name} keyOf={(p) => p.id} minRated={s.minimums.rated} emptyNote={t.stats.personNote(s.minimums.personFilms)} />
            </Section>
            <Section title={t.stats.actorsTitle} testId="stats-actors">
              <Favourites ranked={s.actors} nameOf={(p: PersonFavourite) => p.name} keyOf={(p) => p.id} minRated={s.minimums.rated} emptyNote={t.stats.personNote(s.minimums.personFilms)} />
            </Section>
          </>
        )}

        <Section title={t.stats.decadesTitle} testId="stats-decades">
          <BarList items={s.decades.map((d) => ({ key: String(d.decade), label: t.stats.decade(d.decade), value: d.films }))} />
          {s.unknownYear > 0 && <p className="note">{t.stats.unknownYear(s.unknownYear)}</p>}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, lead, testId, wide, children }: { title: string; lead?: string; testId: string; wide?: boolean; children: ReactNode }) {
  const id = `${testId}-title`;
  return (
    <section className={wide ? 'stats-section stats-section-wide' : 'stats-section'} aria-labelledby={id} data-testid={testId}>
      <h2 className="stats-section-title" id={id}>
        {title}
      </h2>
      {lead && <p className="help">{lead}</p>}
      {children}
    </section>
  );
}

type Bar = { key: string; label: string; value: number; aria?: string };

/** Upright columns with the value on top and the label below; a list for assistive tech. */
function ColumnChart({ items }: { items: Bar[] }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  return (
    <ol className="column-chart" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((i) => (
        <li key={i.key} className="column" style={share(i.value, max)} data-zero={i.value === 0 || undefined} aria-label={i.aria}>
          <span className="column-value" aria-hidden="true">
            {i.value}
          </span>
          <span className="column-track" aria-hidden="true">
            <span className="column-bar" />
          </span>
          <span className="column-label" aria-hidden="true">
            {i.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Horizontal bars: label, bar, value. */
function BarList({ items }: { items: Bar[] }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  return (
    <ol className="bar-list">
      {items.map((i) => (
        <li key={i.key} style={share(i.value, max)}>
          <span className="bar-label">{i.label}</span>
          <span className="bar-track" aria-hidden="true">
            <span className="bar" />
          </span>
          <span className="bar-value">{i.value}</span>
        </li>
      ))}
    </ol>
  );
}

/** Two ranked lists side by side: the most seen and the best rated. */
function Favourites<T extends GenreFavourite | PersonFavourite>({ ranked, nameOf, keyOf, minRated, emptyNote }: { ranked: Ranked<T>; nameOf(x: T): string; keyOf(x: T): string; minRated: number; emptyNote?: string }) {
  const list = (items: T[], note: string, testId: string) =>
    items.length === 0 ? (
      <p className="note">{note}</p>
    ) : (
      <ol className="favourites" data-testid={testId}>
        {items.map((x) => (
          <li key={keyOf(x)}>
            <span className="favourite-name">{nameOf(x)}</span>
            <span className="favourite-meta">{t.stats.favouriteMeta(x.films, x.average)}</span>
          </li>
        ))}
      </ol>
    );
  return (
    <div className="favourite-columns">
      <div>
        <h3 className="favourite-head">{t.stats.mostSeen}</h3>
        {list(ranked.byCount, emptyNote ?? t.stats.bestRatedNote(minRated), 'by-count')}
      </div>
      <div>
        <h3 className="favourite-head">{t.stats.bestRated}</h3>
        {list(ranked.byRating, t.stats.bestRatedNote(minRated), 'by-rating')}
      </div>
    </div>
  );
}
