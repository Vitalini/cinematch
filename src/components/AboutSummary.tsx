import Link from 'next/link';
import { useId } from 'react';
import { t } from '../i18n/index.ts';
import type { AboutYou } from '../server/about-answers.ts';
import { aboutSentence } from './about-sentence.ts';

/**
 * The starting point the viewer gave in one sentence, with Edit; with no answers, an invitation
 * that opens the same form. `onEdit` opens the form in place (Taste); without it the action is a
 * link to the form in edit mode. `compact` (Taste) keeps the block to one row on a phone: the
 * heading is for screen readers only and the sentence sits beside the action, clamped to two
 * lines on screen while screen readers still read all of it.
 */
export function AboutSummary({ about, onEdit, compact = false }: { about: AboutYou | null; onEdit?(): void; compact?: boolean }) {
  const id = useId();
  const sentence = aboutSentence(about);
  const action = sentence ? t.aboutYou.edit : t.aboutYou.invite;
  return (
    <section className={compact ? 'about-summary about-summary-compact' : 'about-summary'} aria-labelledby={id} data-testid="about-summary" data-state={sentence ? 'filled' : 'invite'}>
      <h2 className={compact ? 'field-label visually-hidden-narrow' : 'field-label'} id={id}>
        {t.aboutYou.summaryTitle}
      </h2>
      <p data-testid="about-summary-text">{sentence ?? t.aboutYou.inviteLead}</p>
      {onEdit ? (
        <button type="button" className="link-button" onClick={onEdit} data-testid="about-edit">
          {action}
        </button>
      ) : (
        <Link className="link-button" href="/onboarding?about=edit" data-testid="about-edit">
          {action}
        </Link>
      )}
    </section>
  );
}
