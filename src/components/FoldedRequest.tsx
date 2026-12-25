'use client';

import { ArrowLeft } from 'lucide-react';
import { t } from '../i18n/index.ts';
import type { Query } from './tonight-session.ts';

/** The request as one line: the mood's name, the film the picks are like, or the typed sentence in quotation marks. */
export function requestName(q: Query): string {
  if (q.kind === 'mood') return t.moods[q.moodId].label;
  return q.kind === 'like' ? t.understood.like(q.title, q.year) : t.tonight.quoted(q.text);
}

/**
 * The request folded into one line over the picture of the open film: its name, the way back to the
 * chooser, which pick is open (`position`) and the limits in force. It scrolls away with the page.
 */
export function FoldedRequest({ query, limits, position, onChange }: { query: Query; limits: string; position: string; onChange(): void }) {
  return (
    <div className="folded" role="group" aria-label={t.tonight.request} data-testid="folded-request">
      <div className="folded-pill">
        <ArrowLeft className="icon" aria-hidden="true" />
        <p className="folded-name" data-testid="folded-name">
          {requestName(query)}
        </p>
        <button type="button" className="link-button" onClick={onChange} data-testid="request-change">
          {query.kind === 'text' ? t.tonight.editText : t.tonight.changeMood}
        </button>
      </div>
      {position && (
        <p className="folded-position" data-testid="pick-position" data-short={position.match(/\d+/g)?.join('/')}>
          <span>{position}</span>
        </p>
      )}
      <p className="folded-limits">{limits}</p>
    </div>
  );
}
