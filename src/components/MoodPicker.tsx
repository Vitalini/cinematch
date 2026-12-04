'use client';

import { Armchair, Droplets, Ghost, Heart, Hourglass, Laugh, Leaf, Moon, MountainSnow, Puzzle, Sun, Zap, type LucideIcon } from 'lucide-react';
import { MOODS } from '../engine/moods.ts';
import type { MoodId } from '../engine/types.ts';
import { t } from '../i18n/index.ts';

const MOOD_ICON: Record<MoodId, LucideIcon> = {
  cozy: Armchair,
  funny: Laugh,
  feel_good: Sun,
  romantic: Heart,
  adrenaline: Zap,
  tense: Hourglass,
  scary: Ghost,
  mind_bending: Puzzle,
  moving: Droplets,
  dark_gritty: Moon,
  epic: MountainSnow,
  calm_beautiful: Leaf,
};

/** Twelve mood buttons with an icon each; the active one is pressed. On a phone the hint is read, not shown. */
export function MoodPicker({ value, onPick, disabled }: { value: MoodId | null; onPick(id: MoodId): void; disabled?: boolean }) {
  return (
    <fieldset>
      <legend>{t.tonight.moodLegend}</legend>
      <div className="mood-grid">
        {MOODS.map((m) => {
          const Icon = MOOD_ICON[m.id];
          return (
            <button key={m.id} type="button" className="mood" aria-pressed={value === m.id} disabled={disabled} onClick={() => onPick(m.id)} data-mood={m.id}>
              <Icon className="mood-icon" aria-hidden="true" />
              <span className="mood-label">{t.moods[m.id].label}</span>
              <span className="mood-hint visually-hidden-narrow">{t.moods[m.id].hint}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
