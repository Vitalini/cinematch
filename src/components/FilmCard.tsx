'use client';

import { Check, ChevronUp, Eye, Plus, Sparkle, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Shot } from '../art/scene.ts';
import type { Axes } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import type { RatingLevel } from '../server/rating.ts';
import { closesOnEscape } from './escape.ts';
import { DetailSection, FilmDetail } from './FilmDetail.tsx';
import { filmFacts } from './film-label.ts';
import { FilmArt } from './FilmArt.tsx';
import { InlineMessage, Marked, type CardMessage, type Mark } from './InlineMessage.tsx';
import { RatingChoice } from './RatingChoice.tsx';

/** The state of a card's actions and what each one does. */
export interface CardControls {
  listed: boolean;
  /** Marked as seen, rated or not. */
  seen: boolean;
  level: RatingLevel | null;
  /** This card is saving: every action but the rating waits. */
  busy: boolean;
  /** Another card is being replaced: "Not this" and "Hide" wait. */
  locked?: boolean;
  onList(): void;
  onSeen(): void;
  onNotThis(): void;
  onRate(level: RatingLevel | null): void;
  onHide(): void;
}

/** Where on the card the last action was, so its message shows there. */
type Place = 'row' | 'rating' | 'hide';

/** A longer title takes the smaller size, so it stays whole. */
const SHORT_TITLE = 11;

/**
 * A film as the open pick: its picture across the page, `before`, then the title, the facts, the reason and
 * the actions, then `under` (the row of the five films), `after` and the detail. "Seen it" saves that at
 * once and puts the rating in place of the actions. The detail is open at first; "Less" and Escape close it. The rating is there too,
 * unless the row already shows it, so a card has one rating control. `message` shows where its
 * action was. A card of the list that is not the open one (`shown` is false) stays mounted without
 * its picture. A card being replaced (`replacing`) keeps its height under a skeleton. The heading
 * can take the focus, for a card that was chosen or that replaced another.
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
  shown = true,
  shot,
  before,
  unread,
  under,
  after,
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
  shown?: boolean;
  /** The composition of its picture in this list. */
  shot?: Shot;
  before?: ReactNode;
  /** Lines over the title. */
  unread?: ReactNode;
  under?: ReactNode;
  after?: ReactNode;
}) {
  const { listed, seen, level, busy, locked } = controls;
  const [open, setOpen] = useState(true);
  /** The row keeps the ratings after a tap that clears the checked one. */
  const [asking, setAsking] = useState(false);
  /** A rating chosen in the open detail stays there until the detail closes. */
  const [ratedInDetail, setRatedInDetail] = useState(false);
  const [place, setPlace] = useState<Place>('row');
  const row = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  /** The control that takes the focus once the row has changed: the one pressed is gone. */
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (!focusNext.current) return;
    row.current?.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  });

  const rowRates = asking || (seen && !ratedInDetail);
  const act = (at: Place, run: () => void) => () => {
    setPlace(at);
    run();
  };
  const toggle = () => {
    setOpen(!open);
    if (!open) return;
    setPlace('row');
    setRatedInDetail(false);
    // The detail above the button's place is gone: keep the button on screen.
    requestAnimationFrame(() => more.current?.scrollIntoView({ block: 'nearest' }));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!open || !closesOnEscape(e)) return;
    more.current?.focus();
    toggle();
  };
  const see = () => {
    setPlace('row');
    setRatedInDetail(false);
    if (!seen) controls.onSeen();
    focusNext.current = '[role="radio"]';
  };
  const unsee = () => {
    setAsking(false);
    setPlace('row');
    if (seen) controls.onRate(null);
    focusNext.current = '[data-action="seen"]';
  };
  const rating = (at: Place) => (
    <RatingChoice
      title={film.title}
      value={level}
      onChange={(next) => {
        setPlace(at);
        if (at === 'row') setAsking(next == null);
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
  return (
    <article className="card-film" aria-labelledby={titleId} aria-busy={replacing || undefined} data-testid="film-card">
      {shown && (
        <div className="card-scene">
          <FilmArt film={film} size="full" shot={shot} />
        </div>
      )}
      {before}
      <div className="card-head">
        {unread}
        <h3 className={film.title.length > SHORT_TITLE ? 'card-name card-name-long' : 'card-name'} id={titleId} tabIndex={-1} ref={heading}>
          {film.title}
        </h3>
        <p className="card-facts">
          <span>{filmFacts(film)}</span>
          {film.fresh && <span className="card-fresh">{t.card.fresh}</span>}
        </p>
        {why && (
          <div className="card-reason">
            <Sparkle className="icon" aria-hidden="true" />
            <p className="card-why" data-testid="film-why">
              <span className="visually-hidden">{t.card.whyIntro}</span>
              <Marked text={why} mark={whyTitle} />
            </p>
          </div>
        )}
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
              <button type="button" className="action" disabled={busy} onClick={see} data-action="seen">
                <Eye className="icon" aria-hidden="true" />
                <span>{t.actions.seen}</span>
              </button>
              <button type="button" className="action" disabled={busy || locked} onClick={act('row', controls.onNotThis)} data-action="not_this">
                <X className="icon" aria-hidden="true" />
                <span>{t.actions.notThis}</span>
              </button>
            </div>
          )}
          {messageAt('row')}
        </div>
        {replacing && (
          <div className="card-finding">
            <p data-testid="card-replacing">{t.tonight.replacing}</p>
            <div className="skeleton-line" />
            <div className="skeleton-line short" />
          </div>
        )}
      </div>
      {under}
      {after}
      <div className="card-about" onKeyDown={onKeyDown}>
        <button ref={more} type="button" className="link-button card-more" aria-expanded={open} aria-controls={detailsId} onClick={toggle} data-testid="card-more">
          <span>{open ? t.card.less : t.card.more}</span>
          <span className="visually-hidden">{t.card.aboutTitle(film.title)}</span>
          <ChevronUp className="icon" aria-hidden="true" />
        </button>
        <div className="card-details" id={detailsId} role="region" aria-label={t.card.moreAbout(film.title)} aria-live="off" hidden={!open} data-testid="card-details">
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
      </div>
    </article>
  );
}

/**
 * A pick while the list loads, with the boxes of a real one. `words` says what is happening, in the
 * place of the reason; `before`, `under` and `after` are as on the card.
 */
export function FilmCardSkeleton({ words, before, under, after }: { words: ReactNode; before?: ReactNode; under: ReactNode; after?: ReactNode }) {
  return (
    <div className="card-film">
      <div className="card-scene skeleton" aria-hidden="true">
        <div className="skeleton-block" />
      </div>
      {before}
      <div className="card-head">
        <div className="skeleton skeleton-title" aria-hidden="true" />
        <div className="card-words">{words}</div>
        <div className="skeleton skeleton-actions" aria-hidden="true">
          <div className="skeleton-block" />
          <div className="skeleton-block" />
          <div className="skeleton-block" />
        </div>
      </div>
      {under}
      {after}
      <div className="card-about skeleton" aria-hidden="true">
        <div className="skeleton-block skeleton-panel" />
      </div>
    </div>
  );
}
