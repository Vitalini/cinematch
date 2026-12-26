'use client';

import { BarChart3 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { formatDuration, genreLabel, t } from '../i18n/index.ts';
import type { GenreFavourite, Levels, PersonFavourite, Stats as StatsData } from '../server/stats.ts';
import { api, isAbort } from './api-client.ts';
import { Badges, type Badge } from './Badges.tsx';
import { LOAD_LIMIT_MS, LOAD_SLOW_MS, LoadError, loadErrorText, SlowNote, useSlow } from './LoadState.tsx';
import { LEVEL_ICONS } from './RatingChoice.tsx';
import { AboutSummary } from './AboutSummary.tsx';
import type { AboutYou } from '../server/about-answers.ts';
import { RATING_LEVELS } from '../server/rating.ts';

export type StatsLoad = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; stats: StatsData; badges: Badge[]; about: AboutYou | null };

/** Bars as plain CSS: each bar's length is its share of the largest value, and the value is written beside it. */
const share = (n: number, max: number) => ({ '--share': max > 0 ? n / max : 0 }) as CSSProperties;

/** The Stats screen: headline numbers, then the ratings, favourites, decades and the last twelve months. */
export function Stats() {
  const [load, setLoad] = useState<StatsLoad>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    const init = { signal: ctrl.signal, timeoutMs: LOAD_LIMIT_MS };
    Promise.all([api<StatsData>('/api/v1/stats', init), api<Badge[]>('/api/v1/badges', init), api<{ about: AboutYou | null }>('/api/v1/profile', init)])
      .then(([stats, badges, profile]) => { if (!ctrl.signal.aborted) setLoad({ status: 'ready', stats, badges, about: profile.about }); })
      .catch((err) => !ctrl.signal.aborted && !isAbort(err) && setLoad({ status: 'error', message: loadErrorText(err, t.stats.error) }));
    return () => ctrl.abort();
  }, [attempt]);

  return <StatsView load={load} onRetry={() => { setLoad({ status: 'loading' }); setAttempt((a) => a + 1); }} />;
}

/** Render states separately so the payload and accessible markup can be tested without a browser. */
export function StatsView({ load, onRetry }: { load: StatsLoad; onRetry(): void }) {
  const slow = useSlow(load.status === 'loading' ? load : null, LOAD_SLOW_MS);
  // The two states have keys of their own: with a node of the loading state kept, the tiles would move.
  if (load.status === 'loading')
    return (
      <div key="loading" className="stats" role="status" data-testid="stats-loading">
        <p className="visually-hidden">{t.stats.loading}</p>
        <div className="about-summary about-summary-loading" aria-hidden="true">
          <div className="skeleton-line short" />
          <div className="skeleton-line" />
        </div>
        <div className="stat-tiles" aria-hidden="true">
          {[0, 1].map((i) => (
            <div key={i} className="stat-tile skeleton">
              <div className="skeleton-line short" />
              <div className="skeleton-line" />
            </div>
          ))}
        </div>
        {slow && <SlowNote />}
      </div>
    );
  if (load.status === 'error')
    return (
      <LoadError testId="stats-error" message={load.message} onRetry={onRetry} />
    );

  const s = load.stats;
  if (s.rated === 0 && s.seen.films === 0)
    return (
      <div className="state" data-testid="stats-empty">
        <BarChart3 className="state-icon" aria-hidden="true" />
        <h2 className="state-title">{t.stats.emptyTitle}</h2>
        <p>{t.stats.empty}</p>
        <div className="banner-actions">
          <Link className="button" href="/onboarding">
            {t.stats.toTaste}
          </Link>
        </div>
        <div data-testid="stats-about"><AboutSummary about={load.about} /></div>
      </div>
    );

  const hours = Math.round(s.time.totalMinutes / 60);
  const hasSeries = s.seen.series > 0;
  /** "about" before a time that includes an estimated series. */
  const about = (estimated: boolean) => (estimated ? <span className="stat-about">{t.stats.about} </span> : null);
  return (
    <div key="ready" className="stats" data-testid="stats">
      <div data-testid="stats-about"><AboutSummary about={load.about} /></div>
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
      </dl>

      <div className="stats-grid">
        {ratedAny(s.levels.films) && <RatingSplit levels={s.levels.films} title={t.stats.filmRatings} testId="stats-film-ratings" />}
        {ratedAny(s.levels.series) && <RatingSplit levels={s.levels.series} title={t.stats.seriesRatings} testId="stats-series-ratings" />}
      </div>

      <div>
        <Badges badges={load.badges} />
        <Link className="button button-ghost" href="/onboarding" data-testid="stats-earn-badges">{t.stats.earnBadges}</Link>
      </div>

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
            <Section title={t.stats.genresTitle} testId="stats-genres">
              <Favourites items={s.genres} nameOf={(g: GenreFavourite) => genreLabel(g.genre)} keyOf={(g) => g.genre} />
            </Section>
            <Section title={t.stats.directorsTitle} testId="stats-directors">
              <Favourites items={s.directors} nameOf={(p: PersonFavourite) => p.name} keyOf={(p) => p.id} emptyNote={t.stats.personNote(s.minimums.personFilms)} />
            </Section>
            <Section title={t.stats.actorsTitle} testId="stats-actors">
              <Favourites items={s.actors} nameOf={(p: PersonFavourite) => p.name} keyOf={(p) => p.id} emptyNote={t.stats.personNote(s.minimums.personFilms)} />
            </Section>
          </>
        )}

        {s.rated >= s.minimums.favourites && (
          <Section title={t.stats.mostLovedTitle} testId="stats-most-loved">
            {s.mostLoved.length === 0 ? <p className="note">{t.stats.mostLovedEmpty(s.minimums.rated)}</p> : (
              <ol className="favourites">
                {s.mostLoved.map((g) => <li key={g.genre}>
                  <span className="favourite-name">{genreLabel(g.genre)}</span>
                  <span className="favourite-meta">{t.stats.lovedMeta(g.loved, g.rated, Math.round(100 * g.loved / g.rated))}</span>
                </li>)}
              </ol>
            )}
          </Section>
        )}

        <Section title={t.stats.decadesTitle} testId="stats-decades">
          <BarList items={s.decades.map((d) => ({ key: String(d.decade), label: t.stats.decade(d.decade), value: d.films }))} />
          {s.unknownYear > 0 && <p className="note">{t.stats.unknownYear(s.unknownYear)}</p>}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, lead, testId, children }: { title: string; lead?: string; testId: string; children: ReactNode }) {
  const id = `${testId}-title`;
  return (
    <section className="stats-section" aria-labelledby={id} data-testid={testId}>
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

function Favourites<T extends GenreFavourite | PersonFavourite>({ items, nameOf, keyOf, emptyNote }: { items: T[]; nameOf(x: T): string; keyOf(x: T): string; emptyNote?: string }) {
  return (
    <div>
      <h3 className="favourite-head">{t.stats.mostSeen}</h3>
      {items.length === 0 ? (
        emptyNote && <p className="note">{emptyNote}</p>
      ) : (
        <ol className="favourites" data-testid="by-count">
          {items.map((x) => (
            <li key={keyOf(x)}>
              <span className="favourite-name">{nameOf(x)}</span>
              <span className="favourite-meta">{t.stats.favouriteMeta(x.films)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Largest-remainder rounding keeps the three whole percentages at exactly 100 (or zero). */
export function ratingShares(levels: Levels) {
  const counts = [levels.loved, levels.ok, levels.notForMe];
  const total = counts.reduce((sum, n) => sum + n, 0);
  const raw = counts.map((n) => total ? n * 100 / total : 0);
  const percents = raw.map(Math.floor);
  const order = raw.map((n, i) => ({ i, remainder: n - percents[i]! })).sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  const left = total ? 100 - percents.reduce((sum, n) => sum + n, 0) : 0;
  for (let i = 0; i < left; i++) percents[order[i]!.i]!++;
  return RATING_LEVELS.map((level, i) => ({ level, count: counts[i]!, percent: percents[i]! }));
}

/** A split has something to show: at least one title rated. */
const ratedAny = (levels: Levels) => levels.loved + levels.ok + levels.notForMe > 0;

/** The three rating levels of films or of series, each with its count and share. */
function RatingSplit({ levels, title, testId }: { levels: Levels; title: string; testId: string }) {
  const rows = ratingShares(levels);
  return <Section title={title} testId={testId}>
    <dl className="stats-ratings">
      {rows.map(({ level, count, percent }) => {
        const Icon = LEVEL_ICONS[level];
        return <div key={level} data-level={level}>
          <dt><Icon className="icon" aria-hidden="true" />{t.rating[level]}</dt>
          <dd>{t.stats.levelCount(count, percent)}</dd>
        </div>;
      })}
    </dl>
  </Section>;
}
