'use client';

import { Check, Eye } from 'lucide-react';
import { t } from '../i18n/index.ts';

/** The one-tap seen mark: "Seen it" when off, a check and "Seen" when on. A second tap takes it off. */
export function SeenToggle({ pressed, busy, onToggle }: { pressed: boolean; busy?: boolean; onToggle(): void }) {
  const Icon = pressed ? Check : Eye;
  return (
    <button type="button" className="action action-seen" aria-pressed={pressed} aria-label={t.seen.label} disabled={busy} onClick={onToggle} data-action="seen">
      <Icon className="icon" aria-hidden="true" />
      <span>{pressed ? t.seen.pressed : t.seen.label}</span>
    </button>
  );
}
