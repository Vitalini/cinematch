'use client';

import { Activity, Coffee, Droplet, Ghost, Heart, Lightbulb, Moon, Mountain, Smile, Sun, Waves, Zap, type LucideIcon } from 'lucide-react';
import type { CSSProperties, Ref } from 'react';
import { MOODS } from '../engine/moods.ts';
import type { MoodId } from '../engine/types.ts';
import { t } from '../i18n/index.ts';

const ICONS: Record<MoodId, LucideIcon> = {
  cozy: Coffee,
  funny: Smile,
  feel_good: Sun,
  romantic: Heart,
  adrenaline: Zap,
  tense: Activity,
  scary: Ghost,
  mind_bending: Lightbulb,
  moving: Droplet,
  dark_gritty: Moon,
  epic: Mountain,
  calm_beautiful: Waves,
};

/**
 * Twelve mood buttons, each with an icon in a colour of its own; the word names the mood. The chosen
 * one is pressed. Below the laptop width the hint is read, not shown.
 */
export function MoodPicker({ value, onPick, ref }: { value: MoodId | null; onPick(id: MoodId): void; ref?: Ref<HTMLFieldSetElement> }) {
  return (
    <fieldset className="moods" ref={ref}>
      <legend>
        <h2 className="section-title">{t.tonight.moodLegend}</h2>
      </legend>
      <div className="mood-grid">
        {MOODS.map(({ id }) => {
          const Icon = ICONS[id];
          return (
            <button
              key={id}
              type="button"
              className="mood"
              style={{ '--spot': `var(--mood-${id})` } as CSSProperties}
              aria-pressed={value === id}
              onClick={() => onPick(id)}
              data-mood={id}
            >
              <span className="mood-mark" aria-hidden="true">
                <Icon className="icon" />
              </span>
              <span className="mood-text">
                <span className="mood-label">{t.moods[id].label}</span>
                <span className="mood-hint">{t.moods[id].hint}</span>
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
