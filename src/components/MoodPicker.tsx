'use client';

import { MOODS } from '../engine/moods.ts';
import type { MoodId } from '../engine/types.ts';
import { t } from '../i18n/index.ts';

/** Twelve mood buttons; the active one is pressed. */
export function MoodPicker({ value, onPick, disabled }: { value: MoodId | null; onPick(id: MoodId): void; disabled?: boolean }) {
  return (
    <fieldset>
      <legend>{t.tonight.moodLegend}</legend>
      <div className="mood-grid">
        {MOODS.map((m) => (
          <button key={m.id} type="button" className="mood" aria-pressed={value === m.id} disabled={disabled} onClick={() => onPick(m.id)} data-mood={m.id}>
            <span className="mood-label">{t.moods[m.id].label}</span>
            <span className="mood-hint">{t.moods[m.id].hint}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
