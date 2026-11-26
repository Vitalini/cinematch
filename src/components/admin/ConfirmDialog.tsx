'use client';

import { TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { t } from '../../i18n/index.ts';

/**
 * A modal confirmation on the native `<dialog>`: focus is trapped, Escape cancels. With
 * `requireText`, the confirm button stays off until that exact text is typed (delete, restore).
 */
export function ConfirmDialog({
  open,
  title,
  text,
  confirmLabel,
  requireText,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  text: string;
  confirmLabel: string;
  requireText?: string;
  busy?: boolean;
  error?: string | null;
  onConfirm(): void;
  onCancel(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const titleId = useId();
  const inputId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setTyped('');
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);
  const ready = !busy && (requireText == null || typed.trim() === requireText.trim());
  return (
    <dialog
      ref={ref}
      className="admin-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onConfirm();
        }}
      >
        <div className="admin-dialog-head">
          <TriangleAlert className="icon" aria-hidden="true" />
          <h2 id={titleId}>{title}</h2>
        </div>
        <p>{text}</p>
        {requireText != null && (
          <div className="admin-field">
            <label className="help" htmlFor={inputId}>
              {t.admin.editor.typeToConfirm(requireText)}
            </label>
            <input id={inputId} className="text-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
        )}
        {error && (
          <p className="help note-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-dialog-actions">
          <button type="button" className="button button-ghost button-small" onClick={onCancel} disabled={busy}>
            {t.admin.cancel}
          </button>
          <button type="submit" className="button button-danger button-small" disabled={!ready}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
