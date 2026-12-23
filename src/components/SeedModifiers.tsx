'use client';

import { Check } from 'lucide-react';
import type { SeedModifier } from '../engine/types.ts';
import { t } from '../i18n/index.ts';

/** The modifiers a "Films like this" request offers. `faster` stays a free-text word. */
export const SEED_MODIFIERS = ['lighter', 'darker', 'shorter', 'newer'] as const satisfies readonly SeedModifier[];
export type OfferedModifier = (typeof SEED_MODIFIERS)[number];

const OPPOSITE: Partial<Record<OfferedModifier, OfferedModifier>> = { lighter: 'darker', darker: 'lighter' };

/** The modifiers after a tap on `m`. Lighter and darker exclude each other. */
export const toggleModifier = (value: readonly OfferedModifier[], m: OfferedModifier): OfferedModifier[] =>
  SEED_MODIFIERS.filter((x) => (x === m ? !value.includes(m) : value.includes(x) && x !== OPPOSITE[m]));

/** Four toggles, as items of the "Understood as" list. */
export function SeedModifiers({ value, onChange }: { value: readonly OfferedModifier[]; onChange(next: OfferedModifier[]): void }) {
  return SEED_MODIFIERS.map((m) => (
    <li key={m}>
      <button type="button" className="chip-toggle" aria-pressed={value.includes(m)} onClick={() => onChange(toggleModifier(value, m))} data-modifier={m}>
        {value.includes(m) && <Check className="icon" aria-hidden="true" />}
        {t.tonight.modifiers[m]}
      </button>
    </li>
  ));
}
