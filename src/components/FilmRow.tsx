'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { InlineMessage, type CardMessage } from './InlineMessage.tsx';

export interface FilmRowProps {
  /** The film or series id; it names the parts of the row. */
  id: string;
  title: string;
  /** One quiet line under the title: "100 min · Comedy · 2025". */
  facts?: string;
  /** One sentence under the facts: why the film was saved, or its state. */
  line?: ReactNode;
  /** Shown on the right inside the tap area, and read with the title. */
  end?: ReactNode;
  /** The labelled button on the right, outside the tap area. */
  action?: ReactNode;
  /** A tap on the text; a row without it does not open. */
  onOpen?(): void;
  open?: boolean;
  /** Under the row over its full width: the detail or the rating control; one node, or nothing when closed. */
  children?: ReactNode;
  message?: CardMessage;
  /** The row has left its list: only the title and the message, which holds Undo, stay in its place. */
  gone?: boolean;
  testId?: string;
}

/**
 * One film or series as a row: the text on the left, one labelled button on the right, a line below.
 * The whole text is one button that opens the row in place. When a pressed control leaves with a
 * change, the focus goes to the first control the row has then.
 */
export function FilmRow({ id, title, facts, line, end, action, onOpen, open = false, children, message, gone = false, testId }: FilmRowProps) {
  const row = useRef<HTMLLIElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current || document.activeElement !== document.body) return;
    const next = row.current?.querySelector('button');
    next?.focus();
    pressed.current = !next;
  }, [message, gone]);

  const part = (name: string) => `row-${id}-${name}`;
  return (
    <li ref={row} className="film-row" data-testid={testId} onClickCapture={() => (pressed.current = true)}>
      <div className="film-row-head">
        <div className="film-row-main">
          <div className="film-row-text">
            <h3 className="film-row-title" id={part('title')}>
              {title}
            </h3>
            {!gone && facts && (
              <p className="film-row-meta" id={part('facts')}>
                {facts}
              </p>
            )}
            {!gone && line && (
              <p className="film-row-line" data-testid="row-line">
                {line}
              </p>
            )}
          </div>
          {!gone && end && (
            <div className="film-row-end" id={part('end')}>
              {end}
            </div>
          )}
          {!gone && onOpen && (
            <button type="button" className="film-row-open" aria-expanded={open} aria-controls={part('panel')} aria-labelledby={['title', facts && 'facts', end && 'end'].filter(Boolean).map((p) => part(p as string)).join(' ')} onClick={onOpen} />
          )}
        </div>
        {gone ? message && <InlineMessage message={message} /> : action}
      </div>
      {!gone && (
        <div className="film-row-panel" id={part('panel')} hidden={!children}>
          {children}
        </div>
      )}
      {!gone && message && <InlineMessage message={message} />}
    </li>
  );
}
