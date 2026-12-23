'use client';

import { CircleAlert, Info, X } from 'lucide-react';
import { useEffect } from 'react';
import { t } from '../i18n/index.ts';

export interface ToastMessage {
  /** Changes with every message, so the same text twice still shows. */
  id: number;
  text: string;
  tone?: 'error';
  onUndo?: () => void;
}

let lastId = 0;
/** A message with a fresh id. */
export const toastOf = <M extends Omit<ToastMessage, 'id'>>(m: M): M & { id: number } => ({ ...m, id: ++lastId });

/** How long a message stays on screen. */
const TOAST_MS = 8000;

/** A status line pinned to the bottom of the screen, with an optional undo. */
export function Toast({ message, onClose }: { message: ToastMessage | null; onClose(): void }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onClose, TOAST_MS);
    return () => clearTimeout(timer);
  }, [message, onClose]);

  return (
    <div className="toast-region" role="status" aria-live="polite" data-testid="toast">
      {message && (
        <div className={message.tone === 'error' ? 'toast toast-error' : 'toast'} key={message.id}>
          {message.tone === 'error' ? <CircleAlert className="icon" aria-hidden="true" /> : <Info className="icon" aria-hidden="true" />}
          <p>{message.text}</p>
          {message.onUndo && (
            <button
              type="button"
              className="button button-small"
              onClick={() => {
                message.onUndo!();
                onClose();
              }}
            >
              {t.actions.undo}
            </button>
          )}
          <button type="button" className="toast-close" aria-label={t.actions.dismiss} onClick={onClose}>
            <X className="icon" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
