'use client';

import { useState } from 'react';
import { t } from '../i18n/index.ts';
import type { ThemeId, ThemeOffer } from '../server/themes.ts';

/** How many theme packs show before "All packs". */
export const PACKS_SHOWN = 3;

/** Rated and loved films of a pack, toward its two badges. */
export interface PackProgress {
  rated: number;
  loved: number;
  goal: number;
}

/** The themes that have a pack, in the profile's order. */
export const packIds = (themes: readonly ThemeOffer[]): ThemeId[] => themes.filter((th) => th.pack).map((th) => th.id);

/** The name of a pack; null is the starting pack. */
export const packName = (pack: ThemeId | null) => (pack ? t.themes[pack].label : t.onboarding.wellKnown);

/** The first packs in the profile's order, with the chosen one kept in sight; all of them once asked. */
export function shownPacks(packs: readonly ThemeId[], active: ThemeId | null, all: boolean): ThemeId[] {
  return packs.filter((id, i) => all || i < PACKS_SHOWN || id === active);
}

/**
 * The packs as chips that wrap, never sideways: the starting pack (null), three theme packs, then
 * "All packs", which opens the rest in place. A laptop also shows the rated films of each.
 */
export function PackChips({ themes, progressOf, active, onChoose }: { themes: readonly ThemeOffer[]; progressOf(id: ThemeId | null): PackProgress | null; active: ThemeId | null; onChoose(id: ThemeId | null): void }) {
  const [all, setAll] = useState(false);
  const packs = packIds(themes);
  if (packs.length === 0) return null;
  const chip = (pack: ThemeId | null) => {
    const progress = progressOf(pack);
    return (
      <li key={pack ?? 'default'}>
        <button type="button" className="theme-chip" aria-pressed={active === pack} onClick={() => onChoose(pack)} data-testid={pack ? 'theme-chip' : 'pack-default'} data-theme={pack ?? undefined}>
          <span>{packName(pack)}</span>
          {progress && <span className="theme-chip-count">{t.onboarding.packRated(progress.rated, progress.goal)}</span>}
        </button>
      </li>
    );
  };
  return (
    <ul className="theme-chips" data-testid="pack-chips">
      {[null, ...shownPacks(packs, active, all)].map(chip)}
      {packs.length > PACKS_SHOWN && (
        <li>
          <button type="button" className="theme-chip" aria-expanded={all} onClick={() => setAll((a) => !a)} data-testid="all-packs">
            {all ? t.onboarding.fewerPacks : t.onboarding.allPacks}
          </button>
        </li>
      )}
    </ul>
  );
}

/** The progress of the chosen pack in one line. The numbers carry the value; the thin bars repeat it. */
export function PackProgressLine({ progress }: { progress: PackProgress }) {
  const { rated, loved, goal } = progress;
  return (
    <p className="pack-progress">
      {([[t.onboarding.rated(rated, goal), rated], [t.onboarding.loved(loved, goal), loved]] as const).map(([text, count], i) => (
        <span key={i} className="pack-progress-part">
          {i > 0 && <span className="visually-hidden">, </span>}
          <span data-testid="badge-progress">{text}</span>
          <span className="progress-bar" aria-hidden="true">
            <span style={{ width: `${Math.min(1, count / goal) * 100}%` }} />
          </span>
        </span>
      ))}
    </p>
  );
}
