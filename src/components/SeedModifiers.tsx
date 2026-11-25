'use client';

import { Moon, Sparkles, Sun, Timer } from 'lucide-react';
import type { SeedModifier } from '../engine/types.ts';
import { t } from '../i18n/index.ts';

/** The modifiers the "similar to a film" screen offers. `faster` stays a free-text word. */
export const SEED_MODIFIERS = ['lighter', 'darker', 'shorter', 'newer'] as const satisfies readonly SeedModifier[];
export type OfferedModifier = (typeof SEED_MODIFIERS)[number];
const MODIFIER_ICON = { lighter: Sun, darker: Moon, shorter: Timer, newer: Sparkles } as const;

/** Toggle buttons for "lighter", "darker", "shorter" and "newer". Lighter and darker exclude each other. */
export function SeedModifiers({ value, onChange }: { value: readonly OfferedModifier[]; onChange(next: OfferedModifier[]): void }) {
  const toggle = (m: OfferedModifier) => {
    if (value.includes(m)) return onChange(value.filter((x) => x !== m));
    const opposite = m === 'lighter' ? 'darker' : m === 'darker' ? 'lighter' : null;
    onChange([...value.filter((x) => x !== opposite), m]);
  };
  return (
    <fieldset>
      <legend>{t.similar.modifiersLegend}</legend>
      <div className="modifier-grid">
        {SEED_MODIFIERS.map((m) => {
          const Icon = MODIFIER_ICON[m];
          return (
            <button key={m} type="button" className="mood" aria-pressed={value.includes(m)} onClick={() => toggle(m)} data-modifier={m}>
              <Icon className="mood-icon" aria-hidden="true" />
              <span className="mood-label">{t.similar.modifierOptions[m].label}</span>
              <span className="mood-hint">{t.similar.modifierOptions[m].hint}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
