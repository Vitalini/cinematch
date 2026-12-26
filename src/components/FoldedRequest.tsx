'use client';

import { ArrowLeft } from 'lucide-react';
import { t } from '../i18n/index.ts';
import type { Query } from './tonight-session.ts';

/** The request as one line: the mood's name, the film the picks are like, the typed sentence in quotation marks, or where a taste list comes from. */
function requestName(q: Query): string {
  switch (q.kind) {
    case 'mood':
      return t.moods[q.moodId].label;
    case 'like':
      return t.understood.like(q.title, q.year);
    case 'text':
      return t.tonight.quoted(q.text);
    case 'taste':
      return t.tonight.fromTaste;
  }
}

/** The request after "Five films" in the line read out when the picks arrive. */
export function subjectOf(q: Query): string {
  if (q.kind === 'like') return t.tonight.likeSubject(q.title, q.year);
  return q.kind === 'taste' ? t.tonight.tasteSubject : t.tonight.forSubject(requestName(q));
}

/**
 * The request folded into one line over the picture of the open film: its name, which is the way back to
 * the chooser, which pick is open (`position`) and the limits in force. It scrolls away with the page.
 */
export function FoldedRequest({ query, limits, position, onChange }: { query: Query; limits: string; position: string; onChange(): void }) {
  const name = requestName(query);
  return (
    <div className="folded" role="group" aria-label={t.tonight.request} data-testid="folded-request">
      <button type="button" className="folded-pill" aria-label={t.tonight.changeLabel[query.kind](name)} onClick={onChange} data-testid="request-change">
        <ArrowLeft className="icon" aria-hidden="true" />
        <span className="folded-name" data-testid="folded-name">
          {name}
        </span>
        <span className="folded-change">{query.kind === 'text' ? t.tonight.editText : t.tonight.changeMood}</span>
      </button>
      {position && (
        <p className="folded-position" data-testid="pick-position" data-short={position.match(/\d+/g)?.join('/')}>
          <span>{position}</span>
        </p>
      )}
      <p className="folded-limits">{limits}</p>
    </div>
  );
}
