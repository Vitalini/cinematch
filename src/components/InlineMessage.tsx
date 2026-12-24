'use client';

import type { ReactNode } from 'react';
import { t } from '../i18n/index.ts';

/** A part of a text to set in bold: a film title in a sentence. */
export interface Mark {
  start: number;
  length: number;
}

/** A message shown where its action was: what changed or failed, and what can be done about it. */
export interface CardMessage {
  /** Changes with every message, so the same text twice is read twice. */
  id: number;
  text: string;
  tone?: 'error';
  onUndo?: () => void;
  mark?: Mark;
  /** Repeats only the step that failed. */
  onRetry?: () => void;
  onChangeLimits?: () => void;
}

let lastId = 0;
/** A message with a fresh id. */
export const messageOf = <M extends Omit<CardMessage, 'id'>>(m: M): M & { id: number } => ({ ...m, id: ++lastId });

/** A text with one part in bold. */
export function Marked({ text, mark }: { text: string; mark?: Mark }): ReactNode {
  if (!mark) return text;
  const end = mark.start + mark.length;
  return (
    <>
      {text.slice(0, mark.start)}
      <strong>{text.slice(mark.start, end)}</strong>
      {text.slice(end)}
    </>
  );
}

/**
 * One message. A failure interrupts (`role="alert"`). A change is read by the
 * status line of the list, so its text here is silent: a screen reader hears it once.
 */
export function InlineMessage({ message }: { message: CardMessage }) {
  const failed = message.tone === 'error';
  const actions = [
    [message.onUndo, t.actions.undo, 'undo'],
    [message.onRetry, t.actions.tryAgain, 'retry'],
    [message.onChangeLimits, t.tonight.changeLimits, 'change-limits'],
  ] as const;
  return (
    <div className={failed ? 'inline-message inline-message-error' : 'inline-message'} data-testid="inline-message">
      <p key={message.id} role={failed ? 'alert' : undefined}>
        <Marked text={message.text} mark={message.mark} />
      </p>
      {actions.map(
        ([run, label, name]) =>
          run && (
            <button key={name} type="button" className="link-button" onClick={run} data-action={name}>
              {label}
            </button>
          ),
      )}
    </div>
  );
}
