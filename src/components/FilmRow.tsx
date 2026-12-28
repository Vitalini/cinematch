'use client';

import { Sparkle } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { closesOnEscape } from './escape.ts';
import type { ArtFilm } from './film-art.ts';
import { FilmArt } from './FilmArt.tsx';
import { InlineMessage, type CardMessage } from './InlineMessage.tsx';

export interface FilmRowProps {
  /** The film or series id; it names the parts of the row. */
  id: string;
  title: string;
  /** The film of the picture before the text; a row without it is text alone. */
  art?: ArtFilm;
  /** How far from the screen the crop is loaded; without it a little before it comes into view. */
  artNear?: string;
  /** The row stands on its picture, not beside a crop of it. */
  scene?: boolean;
  /** One quiet line under the title: "100 min · Comedy · 2025"; or several, each a line of its own. */
  facts?: string | readonly string[];
  /** One sentence under the facts: why the film was saved, or its state. */
  line?: ReactNode;
  /** Shown on the right inside the tap area, and read with the title. */
  end?: ReactNode;
  /** The labelled button on the right, outside the tap area. */
  action?: ReactNode;
  /** A tap on the text; a row without it does not open. */
  onOpen?(): void;
  open?: boolean;
  /** The id of the region beside the list that shows the film: an open row is then the current one, and has no panel. */
  pane?: string;
  /** Under the row over its full width: the detail or the rating control; one node, or nothing when closed. */
  children?: ReactNode;
  message?: CardMessage;
  /** The row has left its list: only the title and the message, which holds Undo, stay in its place. */
  gone?: boolean;
  testId?: string;
}

/**
 * One film or series as a row: a crop of its picture and the text on the left, one labelled button on
 * the right. In a `scene` row they stand on the picture, and the detail and the message under it.
 * The picture and the text are one button that opens the row in place; Escape closes it and goes back to that button. When a pressed control leaves with a
 * change, the focus goes to the first control the row has then.
 */
export function FilmRow({ id, title, art, artNear, scene = false, facts, line, end, action, onOpen, open = false, pane, children, message, gone = false, testId }: FilmRowProps) {
  const row = useRef<HTMLLIElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current || document.activeElement !== document.body) return;
    const next = row.current?.querySelector('button');
    next?.focus();
    pressed.current = !next;
  }, [message, gone]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open || pane || !onOpen || !closesOnEscape(e)) return;
    row.current?.querySelector<HTMLElement>('.film-row-open')?.focus();
    onOpen();
  };
  const part = (name: string) => `row-${id}-${name}`;
  return (
    <li ref={row} className="film-row" data-testid={testId} onClickCapture={() => (pressed.current = true)} onKeyDown={onKeyDown}>
      <div className={scene ? 'film-row-scene scene-row on-night' : 'film-row-head'}>
        {scene && art && (
          <div className="scene-row-art">
            <FilmArt film={art} size="row" />
          </div>
        )}
        <div className="film-row-main">
          {!scene && art && (
            <div className="film-row-crop">
              <FilmArt film={art} size="thumb" near={artNear} />
            </div>
          )}
          <div className={scene ? 'film-row-text scene-text' : 'film-row-text'}>
            <h3 className={scene ? 'scene-row-title' : 'film-row-title'} id={part('title')}>
              {title}
            </h3>
            {!gone && facts && (
              <p className={scene ? 'scene-row-facts' : 'film-row-meta'} id={part('facts')}>
                {typeof facts === 'string' ? facts : facts.map((line) => <span key={line}>{line}</span>)}
              </p>
            )}
            {!gone && line && (
              <p className="film-row-line" data-testid="row-line">
                {scene ? (
                  <>
                    <Sparkle className="icon" aria-hidden="true" />
                    <span>{line}</span>
                  </>
                ) : (
                  line
                )}
              </p>
            )}
          </div>
          {!gone && end && (
            <div className="film-row-end" id={part('end')}>
              {end}
            </div>
          )}
          {!gone && onOpen && (
            <button type="button" className="film-row-open" {...(pane ? { 'aria-current': open || undefined, 'aria-controls': pane } : { 'aria-expanded': open, 'aria-controls': part('panel') })} aria-labelledby={['title', facts && 'facts', end && 'end'].filter(Boolean).map((p) => part(p as string)).join(' ')} onClick={onOpen} />
          )}
        </div>
        {gone ? !scene && message && <InlineMessage message={message} /> : action}
      </div>
      {!gone && (
        <div className="film-row-panel" id={part('panel')} hidden={!children}>
          {children}
        </div>
      )}
      {(scene || !gone) && message && <InlineMessage message={message} />}
    </li>
  );
}
