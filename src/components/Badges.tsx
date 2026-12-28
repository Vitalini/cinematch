'use client';

import { Award, Heart } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { t } from '../i18n/index.ts';
import type { Badge } from '../server/themes.ts';

export type { Badge } from '../server/themes.ts';

/** How many badges show before "Show all". */
export const BADGES_SHOWN = 6;

/** The id of a badge, as in `data-badge`: "drama:rated". */
export const badgeKey = (b: Badge) => `${b.themeId}:${b.kind}`;
export const badgeName = (b: Badge) => t.themes[b.themeId][b.kind];
const share = (b: Badge) => Math.min(b.count, b.goal) / b.goal;

/** Earned badges first, then the closest to their goal, then in the order given (registry order). */
export function sortBadges(badges: readonly Badge[]): Badge[] {
  return badges
    .map((b, i) => ({ b, i }))
    .sort((x, y) => Number(y.b.earned) - Number(x.b.earned) || share(y.b) - share(x.b) || x.i - y.i)
    .map(({ b }) => b);
}

/** The badges earned in `after` that were not earned in `before`. */
export function newlyEarned(before: readonly Badge[], after: readonly Badge[]): Badge[] {
  const had = new Set(before.filter((b) => b.earned).map(badgeKey));
  return after.filter((b) => b.earned && !had.has(badgeKey(b)));
}

/** The place of the badges while they load: a heading, as many blank panels as show at first, and room for the button. */
export function BadgesLoading() {
  return (
    <div className="badges" aria-hidden="true" data-testid="badges-loading">
      <div className="badges-head">
        <h2 className="section-title">{t.badges.title}</h2>
        <p className="note">{'\u00a0'}</p>
      </div>
      <p className="help">{t.badges.lead}</p>
      <ul className="badges-list">
        {Array.from({ length: BADGES_SHOWN }, (_, i) => (
          <li key={i} className="badges-item">
            <span className="badges-icon" />
            <div className="badges-text">
              <p className="badges-name">{'\u00a0'}</p>
              <p className="badges-what">{'\u00a0'}</p>
              <div className="badges-meter" />
            </div>
          </li>
        ))}
      </ul>
      <span className="button button-ghost button-small">{'\u00a0'}</span>
    </div>
  );
}

/**
 * The theme badges with their progress ("7/10"): six, then "Show all", which leads on to the first badge
 * it adds. "Show fewer" keeps the focus on the button, wherever the shorter list puts it.
 */
export function Badges({ badges }: { badges: readonly Badge[] }) {
  const id = useId();
  const [all, setAll] = useState(false);
  const firstAdded = useRef<HTMLLIElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  if (badges.length === 0) return null;
  const sorted = sortBadges(badges);
  const shown = all ? sorted : sorted.slice(0, BADGES_SHOWN);
  const onToggle = () => {
    flushSync(() => setAll(!all));
    const next = all ? toggle.current : firstAdded.current;
    next?.focus();
    next?.scrollIntoView({ block: 'nearest' });
  };
  const earned = badges.filter((b) => b.earned).length;
  return (
    <section className="badges" aria-labelledby={`${id}-title`} data-testid="badges">
      <div className="badges-head">
        <h2 className="section-title" id={`${id}-title`}>
          {t.badges.title}
        </h2>
        <p className="note">{t.badges.count(earned, badges.length)}</p>
      </div>
      <p className="help">{t.badges.lead}</p>
      <ul className="badges-list">
        {shown.map((b, i) => {
          const key = badgeKey(b);
          const Icon = b.kind === 'loved' ? Heart : Award;
          return (
            <li key={key} {...(i === BADGES_SHOWN && { ref: firstAdded, tabIndex: -1 })} className="badges-item" data-testid="badge" data-badge={key} data-earned={b.earned}>
              <span className="badges-icon" aria-hidden="true">
                <Icon className="icon" />
              </span>
              <div className="badges-text">
                <p className="badges-name" data-testid="badge-name">
                  {badgeName(b)}
                </p>
                <p className="badges-what">{t.badges[b.kind](t.themes[b.themeId].what, b.goal)}</p>
                <div className="badges-meter" aria-hidden="true">
                  <span style={{ width: `${share(b) * 100}%` }} />
                </div>
              </div>
              <div className="badges-end">
                <p className="badges-progress" data-testid="badge-progress">
                  {t.badges.progress(b.count, b.goal)}
                </p>
                {b.earned && <p className="badges-earned">{t.badges.earned}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      {sorted.length > BADGES_SHOWN && (
        <button ref={toggle} type="button" className="button button-ghost button-small" aria-expanded={all} onClick={onToggle}>
          {all ? t.badges.showFewer : t.badges.showAll(sorted.length)}
        </button>
      )}
    </section>
  );
}
