'use client';

import { ArrowUpRight, Check, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { t } from '../i18n/index.ts';
import { SERIES_LEVEL_RATING, seriesLevel, type RatingLevel } from '../server/rating.ts';
import type { SeriesState, SeriesView, WatchState } from '../server/series.ts';
import { api } from './api-client.ts';
import { FilmRow } from './FilmRow.tsx';
import { RatingChoice } from './RatingChoice.tsx';
import type { RowChanges } from './useRowChanges.tsx';

export const putWatch = (body: { seriesId: string; seasonsSeen?: number | 'full'; rating?: number | null }) => api<WatchState>('/api/v1/series/watch', { method: 'PUT', body });
export const deleteWatch = (seriesId: string) => api<{ removed: boolean }>('/api/v1/series/watch', { method: 'DELETE', body: { seriesId } });
/** The watch body that rates a series (9, 6 or 3), or clears its rating with null. A rating marks an unseen series as seen in full. */
export const seriesRatingBody = (seriesId: string, level: RatingLevel | null) => ({ seriesId, rating: level ? SERIES_LEVEL_RATING[level] : null });

const stateOf = (w: WatchState): SeriesState => ({ seen: w.full ? 'full' : 'partial', seasonsSeen: w.seasonsSeen, rating: w.rating });
const UNSEEN: SeriesState = { seen: 'none', seasonsSeen: null, rating: null };

/** Years, seasons, episodes and the runtime per episode, "about" where a count is a default. */
export function seriesMeta(s: SeriesView): string[] {
  return [
    t.series.years(s.startYear, s.endYear),
    s.seasons != null ? t.series.seasons(s.seasons) : null,
    s.episodes != null ? t.series.episodes(s.episodes, s.episodesEstimated) : t.series.unknownLength,
    t.series.runtime(s.episodeRuntimeMin, s.runtimeEstimated),
  ].filter((x): x is string => !!x);
}

/**
 * A series in Search. "Seen it" marks it as seen in full and opens the row, and a second tap takes the mark off. The
 * row opens to its facts, the same mark, a stepper from 1 to the season count (only when the count is
 * known) and the rating. A rating marks an unseen series as seen in full; a tap on the checked level
 * clears the rating and keeps the series seen. Every change is saved at once and can be undone.
 */
export function SeriesRow({ series, initial, changes }: { series: SeriesView; initial: SeriesState; changes: RowChanges }) {
  const [state, setState] = useState<SeriesState>(initial);
  const [open, setOpen] = useState(false);
  const seasons = series.seasons ?? 1;
  const canStep = seasons > 1;
  const full = state.seen === 'full';

  /** A change of the watch: what it saves, and the state it leaves. */
  const step = (save: () => Promise<SeriesState>) => {
    let next = state;
    return {
      save: async () => {
        next = await save();
      },
      show: () => setState(next),
    };
  };
  const watch = (seasonsSeen: number | 'full', rating?: number | null) => putWatch({ seriesId: series.id, seasonsSeen, ...(rating !== undefined ? { rating } : {}) }).then(stateOf);
  const unwatch = () => deleteWatch(series.id).then(() => UNSEEN);
  const change = (text: string, save: () => Promise<SeriesState>) =>
    void changes.change(
      series.id,
      text,
      step(save),
      step(() => (state.seen === 'none' ? unwatch() : watch(full ? 'full' : state.seasonsSeen!, state.rating))),
    );

  const mark = (n: number) => change(n >= seasons ? t.series.markedFull(series.title) : t.series.markedSeasons(series.title, n), () => watch(n));
  const toggleFull = () => (full ? change(t.series.unmarked(series.title), unwatch) : change(t.series.markedFull(series.title), () => watch('full')));
  const rate = (next: RatingLevel | null) =>
    change(next ? t.rating.saved(series.title, t.rating[next]) : t.rating.seriesCleared(series.title), () => putWatch(seriesRatingBody(series.id, next)).then(stateOf));

  const level = seriesLevel(state.rating);
  const seen = full ? t.series.full : state.seen === 'partial' && t.series.progressSeasons(state.seasonsSeen ?? 1, series.seasons);
  const shown = full ? seasons : (state.seasonsSeen ?? 1);
  const fullButton = (name: string, props: { className: string; 'aria-label'?: string; 'data-action': string }) => (
    <button
      type="button"
      aria-pressed={full}
      onClick={() => {
        toggleFull();
        if (!full) setOpen(true);
      }}
      {...props}
    >
      {full && <Check className="icon" aria-hidden="true" />}
      <span>{name}</span>
    </button>
  );
  return (
    <FilmRow
      id={series.id}
      testId="search-series"
      title={series.title}
      art={series}
      facts={[t.series.kind, series.startYear, series.seasons != null && t.series.seasons(series.seasons)].filter(Boolean).join(' · ')}
      line={[level && t.search.rated[level], seen].filter(Boolean).join(' · ')}
      action={fullButton(t.actions.seen, { className: 'button button-ghost button-small film-row-action', 'aria-label': t.search.actionLabel(t.actions.seen, series.title), 'data-action': 'series-seen' })}
      open={open}
      onOpen={() => setOpen((o) => !o)}
      message={changes.row(series.id).message}
    >
      {open && (
        <>
          <p className="film-row-meta" data-testid="series-meta">
            {seriesMeta(series).join(' · ')}
          </p>
          {series.excerpt && <p className="card-excerpt">{series.excerpt}</p>}
          {series.wikipediaUrl && (
            <p className="card-source">
              <a href={series.wikipediaUrl} target="_blank" rel="noopener noreferrer" aria-label={t.card.wikipediaLink(series.title)}>
                {t.card.readMore}
                <ArrowUpRight className="icon" aria-hidden="true" />
              </a>
            </p>
          )}
          <div className="series-watch" role="group" aria-label={t.series.actions(series.title)}>
            {fullButton(t.series.full, { className: 'action action-seen', 'data-action': 'series-full' })}
            {canStep && state.seen === 'none' && (
              <button type="button" className="action" onClick={() => mark(1)} data-action="series-seasons">
                <span>{t.series.bySeason}</span>
              </button>
            )}
            {canStep && state.seen !== 'none' && (
              <div className="season-stepper" role="group" aria-label={t.series.seasonsLegend(series.title)}>
                <button type="button" className="action stepper-button" aria-label={t.series.fewer} disabled={shown <= 1} onClick={() => mark(shown - 1)} data-action="season-less">
                  <Minus className="icon" aria-hidden="true" />
                </button>
                <output className="stepper-value" aria-live="polite" data-testid="seasons-seen">
                  {t.series.seasonsValue(shown, seasons)}
                </output>
                <button type="button" className="action stepper-button" aria-label={t.series.more} disabled={shown >= seasons} onClick={() => mark(shown + 1)} data-action="season-more">
                  <Plus className="icon" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
          <RatingChoice title={series.title} value={level} prompt={t.rating.prompt} onChange={rate} />
        </>
      )}
    </FilmRow>
  );
}
