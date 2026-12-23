'use client';

import { useLayoutEffect, useRef } from 'react';
import { t } from '../i18n/index.ts';
import type { Query } from './tonight-session.ts';

/** The request as one line: the mood's name, the film the picks are like, or the typed sentence in quotation marks. */
export function requestName(q: Query): string {
  if (q.kind === 'mood') return t.moods[q.moodId].label;
  return q.kind === 'like' ? t.understood.like(q.title, q.year) : t.tonight.quoted(q.text);
}

/**
 * The request folded into a bar at the top of the picks, with the limits in force and the way back
 * to the chooser. It sticks while the page scrolls, and its height becomes the page's scroll
 * padding, so a control reached with Tab never lands behind it.
 */
export function FoldedRequest({ query, limits, onChange }: { query: Query; limits: string; onChange(): void }) {
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const observer = new ResizeObserver(([entry]) => {
      const el = entry!.target as HTMLElement;
      root.style.setProperty('--folded-bar', getComputedStyle(el).position === 'sticky' ? `${el.offsetHeight}px` : '0px');
    });
    observer.observe(bar.current!);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--folded-bar');
    };
  }, []);
  return (
    <div className="folded" role="group" aria-label={t.tonight.request} ref={bar} data-testid="folded-request">
      <div className="folded-text">
        <p className="folded-name" data-testid="folded-name">
          {requestName(query)}
        </p>
        <p className="folded-limits">{limits}</p>
      </div>
      <button type="button" className="button button-ghost button-small" onClick={onChange} data-testid="request-change">
        {query.kind === 'text' ? t.tonight.editText : t.tonight.changeMood}
      </button>
    </div>
  );
}
