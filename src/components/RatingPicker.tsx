'use client';

import { useEffect, useId, useRef } from 'react';
import { t } from '../i18n/index.ts';
import { RATINGS } from './feedback-client.ts';

/** The rating offer after a seen tap: ten rating buttons and "Skip". Focus lands on the group when it opens. */
export function RatingPicker({ title, onRate, onSkip, busy }: { title: string; onRate(n: number): void; onSkip(): void; busy?: boolean }) {
  const id = useId();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="rating" role="group" aria-labelledby={id} data-testid="rating-picker">
      <p className="rating-legend" id={id}>
        {t.actions.ratingLegend(title)}
      </p>
      <div className="rating-scale">
        {RATINGS.map((n) => (
          <button key={n} ref={n === 1 ? first : undefined} type="button" className="rating-step" aria-label={t.actions.ratingOption(n)} disabled={busy} onClick={() => onRate(n)}>
            {n}
          </button>
        ))}
      </div>
      <div className="rating-actions">
        <button type="button" className="button button-ghost button-small" disabled={busy} onClick={onSkip}>
          {t.seen.skip}
        </button>
      </div>
    </div>
  );
}
