import Link from 'next/link';
import { useId } from 'react';
import { t } from '../i18n/index.ts';
import type { AboutYou } from '../server/about-answers.ts';
import { aboutSentence } from './about-sentence.ts';

/**
 * The starting point the viewer gave in one sentence, with Edit; with no answers, an invitation
 * that opens the same form. `onEdit` opens the form in place (Taste); without it the action is a
 * link to the form in edit mode.
 */
export function AboutSummary({ about, onEdit }: { about: AboutYou | null; onEdit?(): void }) {
  const id = useId();
  const sentence = aboutSentence(about);
  const action = sentence ? t.aboutYou.edit : t.aboutYou.invite;
  return (
    <section className="about-summary" aria-labelledby={id} data-testid="about-summary" data-state={sentence ? 'filled' : 'invite'}>
      <div className="about-summary-text">
        <h2 className="field-label" id={id}>
          {t.aboutYou.summaryTitle}
        </h2>
        <p data-testid="about-summary-text">{sentence ?? t.aboutYou.inviteLead}</p>
      </div>
      {onEdit ? (
        <button type="button" className="button button-ghost button-small" onClick={onEdit} data-testid="about-edit">
          {action}
        </button>
      ) : (
        <Link className="button button-ghost button-small" href="/onboarding?about=edit" data-testid="about-edit">
          {action}
        </Link>
      )}
    </section>
  );
}
