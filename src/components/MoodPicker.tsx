'use client';

import type { Ref } from 'react';
import { MOODS } from '../engine/moods.ts';
import type { MoodId } from '../engine/types.ts';
import { t } from '../i18n/index.ts';

/** Twelve mood buttons; the chosen one is pressed. Below the laptop width the hint is read, not shown. */
export function MoodPicker({ value, onPick, ref }: { value: MoodId | null; onPick(id: MoodId): void; ref?: Ref<HTMLFieldSetElement> }) {
  return (
    <fieldset className="moods" ref={ref}>
      <legend className="visually-hidden">{t.tonight.moodLegend}</legend>
      <div className="mood-grid">
        {MOODS.map((m) => (
          <button key={m.id} type="button" className="mood" aria-pressed={value === m.id} onClick={() => onPick(m.id)} data-mood={m.id}>
            <span className="mood-label">{t.moods[m.id].label}</span>
            <span className="mood-hint">{t.moods[m.id].hint}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
