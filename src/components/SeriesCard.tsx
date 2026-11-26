'use client';

import { Check, Layers, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import type { SeriesState, SeriesView, WatchState } from '../server/series.ts';
import { api } from './api-client.ts';
import { FilmCover } from './FilmCover.tsx';
import { RatingPicker } from './RatingPicker.tsx';
import { toastOf, type ToastMessage } from './Toast.tsx';

export const putWatch = (body: { seriesId: string; seasonsSeen?: number | 'full'; rating?: number | null }) => api<WatchState>('/api/v1/series/watch', { method: 'PUT', body });
export const deleteWatch = (seriesId: string) => api<{ removed: boolean }>('/api/v1/series/watch', { method: 'DELETE', body: { seriesId } });

const stateOf = (w: WatchState): SeriesState => ({ seen: w.full ? 'full' : 'partial', seasonsSeen: w.seasonsSeen, rating: w.rating });
const UNSEEN: SeriesState = { seen: 'none', seasonsSeen: null, rating: null };

/** The cover facts of a series: its start year stands in for a film's year. */
export const seriesCover = (s: SeriesView) => ({ id: s.id, title: s.title, primaryGenre: s.primaryGenre, year: s.startYear });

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
 * A series card: the cover labelled "Series", the facts, and the watch mark. "Seen in full" saves
 * at once and a second tap takes it off; "Some seasons" opens a stepper from 1 to the season count
 * (shown only when the count is known). The first mark offers the 1-10 rating.
 */
export function SeriesCard({ series, initial, say }: { series: SeriesView; initial: SeriesState; say(m: ToastMessage): void }) {
  const [state, setState] = useState<SeriesState>(initial);
  const [offer, setOffer] = useState(false);
  const [busy, setBusy] = useState(false);
  const titleId = `series-${series.id}`;
  const seasons = series.seasons ?? 1;
  const canStep = seasons > 1;

  const run = async (action: () => Promise<SeriesState>, text?: (s: SeriesState) => string, undo?: SeriesState) => {
    setBusy(true);
    try {
      const next = await action();
      setState(next);
      if (text) say(toastOf({ text: text(next), onUndo: undo ? () => void restore(undo) : undefined }));
      return true;
    } catch {
      say(toastOf({ text: t.actions.failed, tone: 'error' }));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = (seasonsSeen: number | 'full', rating?: number | null) => putWatch({ seriesId: series.id, seasonsSeen, ...(rating !== undefined ? { rating } : {}) }).then(stateOf);
  /** Puts back an earlier state: the undo of a change. */
  const restore = (before: SeriesState) =>
    run(async () => {
      if (before.seen === 'none') {
        await deleteWatch(series.id);
        setOffer(false);
        return UNSEEN;
      }
      return save(before.seen === 'full' ? 'full' : before.seasonsSeen!, before.rating);
    }, () => t.actions.undone);

  const markedText = (s: SeriesState) => (s.seen === 'full' ? t.series.markedFull(series.title) : t.series.markedSeasons(series.title, s.seasonsSeen ?? 1));
  const mark = async (seasonsSeen: number | 'full') => {
    const before = state;
    if (await run(() => save(seasonsSeen), markedText, before)) {
      if (before.seen === 'none') setOffer(true);
    }
  };
  const toggleFull = () => {
    if (state.seen !== 'full') return void mark('full');
    const before = state;
    setOffer(false);
    void run(
      async () => {
        await deleteWatch(series.id);
        return UNSEEN;
      },
      () => t.series.unmarked(series.title),
      before,
    );
  };
  const rate = async (rating: number) => {
    if (await run(() => putWatch({ seriesId: series.id, rating }).then(stateOf), () => t.series.rated(series.title, rating))) setOffer(false);
  };

  const shown = state.seen === 'full' ? seasons : state.seasonsSeen;
  return (
    <article className="card card-series" aria-labelledby={titleId} data-testid="series-card">
      <div className="card-poster">
        <FilmCover film={seriesCover(series)} variant="card" kind={t.series.kind} />
      </div>
      <div className="card-body">
        <div className="card-head">
          <p className="card-kicker">
            <span className="kind-badge">
              <Layers className="icon" aria-hidden="true" />
              {t.series.kind}
            </span>
          </p>
          <h3 className="card-title" id={titleId}>
            {series.title}
          </h3>
          <p className="card-meta" data-testid="series-meta">
            {seriesMeta(series).join(' · ')}
          </p>
          <ul className="card-genres" aria-label={t.card.genres}>
            {series.genres.slice(0, 3).map((g) => (
              <li key={g}>{genreLabel(g)}</li>
            ))}
          </ul>
        </div>
        {series.excerpt && <p className="card-excerpt">{series.excerpt}</p>}
        {series.wikipediaUrl && (
          <p className="card-source">
            <a href={series.wikipediaUrl} target="_blank" rel="noopener noreferrer" aria-label={t.card.wikipediaLink(series.title)}>
              {t.card.fromWikipedia}
            </a>
          </p>
        )}
        {state.rating != null && <p className="note series-rating">{t.series.yourRating(state.rating)}</p>}
        <div className="card-actions" role="group" aria-label={t.series.actions(series.title)}>
          <button type="button" className="action action-seen" aria-pressed={state.seen === 'full'} disabled={busy} onClick={toggleFull} data-action="series-full">
            {state.seen === 'full' ? <Check className="icon" aria-hidden="true" /> : <Layers className="icon" aria-hidden="true" />}
            <span>{t.series.full}</span>
          </button>
          {canStep && state.seen === 'none' && (
            <button type="button" className="action" disabled={busy} onClick={() => void mark(1)} data-action="series-seasons">
              <span>{t.series.bySeason}</span>
            </button>
          )}
          {canStep && state.seen !== 'none' && (
            <div className="season-stepper" role="group" aria-label={t.series.seasonsLegend(series.title)}>
              <button type="button" className="action stepper-button" aria-label={t.series.fewer} disabled={busy || (shown ?? 1) <= 1} onClick={() => void mark((shown ?? 1) - 1)} data-action="season-less">
                <Minus className="icon" aria-hidden="true" />
              </button>
              <output className="stepper-value" aria-live="polite" data-testid="seasons-seen">
                {t.series.seasonsValue(shown ?? 1, seasons)}
              </output>
              <button type="button" className="action stepper-button" aria-label={t.series.more} disabled={busy || (shown ?? 1) >= seasons} onClick={() => void mark((shown ?? 1) + 1)} data-action="season-more">
                <Plus className="icon" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
        {offer && <RatingPicker title={series.title} busy={busy} onRate={(n) => void rate(n)} onSkip={() => setOffer(false)} />}
      </div>
    </article>
  );
}
