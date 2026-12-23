'use client';

import { Frown, Heart, Meh, type LucideIcon } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { t } from '../i18n/index.ts';
import { RATING_LEVELS, type RatingLevel } from '../server/rating.ts';

/** The icon of each level, also drawn on a rated tile. */
export const LEVEL_ICONS: Record<RatingLevel, LucideIcon> = { loved: Heart, ok: Meh, not_for_me: Frown };
const ARROW_STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** The level after a tap: a tap on the checked level clears the rating. */
export const nextLevel = (current: RatingLevel | null, tapped: RatingLevel): RatingLevel | null => (current === tapped ? null : tapped);

/** Arrow keys move the focus between the three levels; Space or Enter chooses one. */
function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
  const step = ARROW_STEP[e.key];
  if (!step) return;
  const radios = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const at = radios.findIndex((r) => r === document.activeElement);
  if (at < 0) return;
  e.preventDefault();
  radios[(at + step + radios.length) % radios.length]!.focus();
}

/**
 * The rating of a film or a series: Loved it, It was OK, Not for me, one tap each. A tap on the
 * checked level calls `onChange(null)`. One level is in the tab order (the checked one, else the
 * first); `prompt` is a visible line above the levels. The levels are words; `tile` draws icons
 * instead, for the Taste grid: the words stay as their names, and `RatingLegend` shows them once.
 */
export function RatingChoice({ title, value, onChange, prompt, tile }: { title: string; value: RatingLevel | null; onChange(next: RatingLevel | null): void; prompt?: string; tile?: boolean }) {
  const focusable = value ?? RATING_LEVELS[0];
  return (
    <div className={tile ? 'rating-choice rating-choice-tile' : 'rating-choice'} role="radiogroup" aria-label={t.rating.group(title)} data-testid="rating-choice" onKeyDown={moveFocus}>
      {prompt && (
        <p className="rating-choice-prompt" aria-hidden="true">
          {prompt}
        </p>
      )}
      <div className="rating-choice-options">
        {RATING_LEVELS.map((level) => {
          const Icon = LEVEL_ICONS[level];
          return (
            <button
              key={level}
              type="button"
              role="radio"
              className="rating-choice-option"
              aria-checked={value === level}
              tabIndex={level === focusable ? 0 : -1}
              data-level={level}
              onClick={() => onChange(nextLevel(value, level))}
            >
              {tile && <Icon className="icon" aria-hidden="true" />}
              <span className={tile ? 'visually-hidden' : undefined}>{t.rating[level]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The three levels with their icons and words, once above controls that draw the icons only. */
export function RatingLegend() {
  return (
    <ul className="rating-legend" aria-hidden="true">
      {RATING_LEVELS.map((level) => {
        const Icon = LEVEL_ICONS[level];
        return (
          <li key={level}>
            <Icon className="icon" />
            {t.rating[level]}
          </li>
        );
      })}
    </ul>
  );
}
