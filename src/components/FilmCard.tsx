'use client';

import { Check, ChevronDown, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Axes } from '../engine/types.ts';
import { genreLabel, t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import type { RatingLevel } from '../server/rating.ts';
import { DetailSection, FilmDetail } from './FilmDetail.tsx';
import { shownGenre } from './film-label.ts';
import { InlineMessage, Marked, type CardMessage, type Mark } from './InlineMessage.tsx';
import { RatingChoice } from './RatingChoice.tsx';
import { feelLine, filmAxes, titleBlockClass } from './title-block.ts';

/** The state of a card's actions and what each one does. */
export interface CardControls {
  listed: boolean;
  level: RatingLevel | null;
  /** This card is saving: every action but the rating waits. */
  busy: boolean;
  /** Another card is being replaced: "Not this" and "Hide" wait. */
  locked?: boolean;
  onList(): void;
  onNotThis(): void;
  onRate(level: RatingLevel | null): void;
  onHide(): void;
}

/** Where on the card the last action was, so its message shows there. */
type Place = 'row' | 'rating' | 'hide';

const factsOf = (film: FilmView) => {
  const genre = shownGenre(film);
  return [film.year, film.runtimeMin != null ? t.card.minutes(film.runtimeMin) : t.card.unknownRuntime, genre ? genreLabel(genre) : null].filter((x) => x != null).join(' · ');
};

/** Who made the film and one sign of how it was received: the critics, else its awards. */
const creditsOf = (film: FilmView) =>
  [film.directors.join(', '), film.criticScore != null ? t.card.criticsLiked(film.criticScore) : film.awardWins > 0 ? t.card.awardWins(film.awardWins) : ''].filter(Boolean).join(' · ');

/**
 * A film card: the title on its colour block with the facts and the feel, then the reason, the
 * credits and the actions. "Seen it" puts the rating in place of the actions. "More about this
 * film" opens the detail in place; the rating is there too, unless the row already shows it, so a
 * card has one rating control. `message` shows where its action was. A card being replaced
 * (`replacing`) keeps its height under a skeleton. The heading can take the focus, for a card that
 * replaced another. A search result may have no reason line.
 */
export function FilmCard({
  film,
  why,
  whyTitle,
  reasons,
  lovedAxes,
  controls,
  message,
  replacing = false,
}: {
  film: FilmView;
  why?: string;
  /** The film title in `why`, set in bold. */
  whyTitle?: Mark;
  reasons: readonly string[];
  lovedAxes?: Axes;
  controls: CardControls;
  message?: CardMessage;
  replacing?: boolean;
}) {
  const { listed, level, busy, locked } = controls;
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  /** A rating chosen in the open detail stays there until the detail closes. */
  const [ratedInDetail, setRatedInDetail] = useState(false);
  const [place, setPlace] = useState<Place>('row');
  const row = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The control that takes the focus once the row has changed: the one pressed is gone. */
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (!focusNext.current) return;
    row.current?.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  });

  const detailOpen = open && !replacing;
  const rowRates = asking || (level != null && !ratedInDetail);
  const act = (at: Place, run: () => void) => () => {
    setPlace(at);
    run();
  };
  const toggle = (button: HTMLElement) => {
    setOpen(!open);
    if (!open) return;
    setPlace('row');
    setRatedInDetail(false);
    // The detail above the button's place is gone: keep the button on screen.
    requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest' }));
  };
  const ask = () => {
    setAsking(true);
    focusNext.current = '[role="radio"]';
  };
  const unsee = () => {
    setAsking(false);
    setPlace('row');
    if (level != null) controls.onRate(null);
    focusNext.current = '[data-action="seen"]';
  };
  const rating = (at: Place) => (
    <RatingChoice
      title={film.title}
      value={level}
      onChange={(next) => {
        setPlace(at);
        if (at === 'row') setAsking(true);
        else setRatedInDetail(true);
        controls.onRate(next);
      }}
    />
  );
  /** The message's button leaves with it, so the focus goes to the title. */
  const leaving = (run?: () => void) =>
    run &&
    (() => {
      heading.current?.focus({ preventScroll: true });
      run();
    });
  const messageAt = (at: Place) => message && place === at && <InlineMessage message={{ ...message, onUndo: leaving(message.onUndo), onRetry: leaving(message.onRetry) }} />;

  const titleId = `film-${film.id}`;
  const detailsId = `card-details-${film.id}`;
  const axes = filmAxes(film);
  const credits = creditsOf(film);
  return (
    <article className="card card-film" aria-labelledby={titleId} aria-busy={replacing || undefined} data-testid="film-card">
      <div className={`card-block ${titleBlockClass(film)}`}>
        <p className="card-facts">
          <span>{factsOf(film)}</span>
          {film.fresh && <span className="card-fresh">{t.card.fresh}</span>}
        </p>
        <h3 className="card-name" id={titleId} tabIndex={-1} ref={heading}>
          {film.title}
        </h3>
        {axes && <p className="card-feel">{feelLine(axes)}</p>}
      </div>
      <div className="card-content">
        {why && (
          <p className="card-why" data-testid="film-why">
            <span className="visually-hidden">{t.card.whyIntro}</span>
            <Marked text={why} mark={whyTitle} />
          </p>
        )}
        {credits && <p className="card-credits">{credits}</p>}
        {/* The page's status line names each change, so the controls are silent. */}
        <div className="card-row" aria-live="off" ref={row}>
          {rowRates ? (
            <>
              {rating('row')}
              <button type="button" className="link-button" onClick={unsee} data-action="not_seen">
                {t.actions.notSeen}
              </button>
            </>
          ) : (
            <div className="card-actions" role="group" aria-label={t.actions.group(film.title)}>
              <button type="button" className="action action-primary" aria-pressed={listed} disabled={busy} onClick={act('row', controls.onList)} data-action="watchlist">
                {listed ? <Check className="icon" aria-hidden="true" /> : <Plus className="icon" aria-hidden="true" />}
                <span>{listed ? t.actions.onList : t.actions.watchlist}</span>
              </button>
              <button type="button" className="action" disabled={busy || locked} onClick={act('row', controls.onNotThis)} data-action="not_this">
                <span>{t.actions.notThis}</span>
              </button>
              <button type="button" className="action" disabled={busy} onClick={ask} data-action="seen">
                <span>{t.actions.seen}</span>
              </button>
            </div>
          )}
          {messageAt('row')}
        </div>
        <button type="button" className="link-button card-more" aria-expanded={detailOpen} aria-controls={detailsId} onClick={(e) => toggle(e.currentTarget)} data-testid="card-more">
          <span>{detailOpen ? t.card.less : t.card.more}</span>
          <span className="visually-hidden">{t.card.aboutTitle(film.title)}</span>
          <ChevronDown className="icon" aria-hidden="true" />
        </button>
      </div>
      <div className="card-details" id={detailsId} role="region" aria-label={t.card.moreAbout(film.title)} aria-live="off" hidden={!detailOpen} data-testid="card-details">
        <FilmDetail film={film} reasons={reasons} shownReason={why} lovedAxes={lovedAxes}>
          {!rowRates && (
            <DetailSection title={t.detail.seen}>
              {rating('rating')}
              {messageAt('rating')}
            </DetailSection>
          )}
          <div>
            <button type="button" className="link-button card-hide" disabled={busy || locked} onClick={act('hide', controls.onHide)} data-action="hide">
              {t.actions.hide}
            </button>
            {messageAt('hide')}
          </div>
        </FilmDetail>
      </div>
      {replacing && (
        <div className="card-finding skeleton">
          <div className="skeleton-block" />
          <div className="card-content">
            <p className="card-credits" data-testid="card-replacing">
              {t.tonight.replacing}
            </p>
            <div className="skeleton-line" />
            <div className="skeleton-line short" />
          </div>
        </div>
      )}
    </article>
  );
}

/** A card while picks load: the title block, three lines and the action row. */
export function FilmCardSkeleton() {
  return (
    <div className="card card-film skeleton" aria-hidden="true">
      <div className="card-block skeleton-block">
        <div className="skeleton-title" />
      </div>
      <div className="card-content">
        <div className="skeleton-line" />
        <div className="skeleton-line" />
        <div className="skeleton-line short" />
        <div className="skeleton-block skeleton-bar" />
      </div>
    </div>
  );
}
