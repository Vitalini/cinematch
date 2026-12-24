import Link from 'next/link';
import { useId } from 'react';
import { t } from '../i18n/index.ts';
import type { AboutYou } from '../server/about-answers.ts';
import { aboutSentence } from './about-sentence.ts';

/** The starting point the viewer gave in one sentence, with a link to change it; with no answers, an invitation. */
export function AboutSummary({ about }: { about: AboutYou | null }) {
  const id = useId();
  const sentence = aboutSentence(about);
  return (
    <section className="about-summary" aria-labelledby={id} data-testid="about-summary" data-state={sentence ? 'filled' : 'invite'}>
      <h2 className="field-label" id={id}>
        {t.aboutYou.summaryTitle}
      </h2>
      <p data-testid="about-summary-text">{sentence ?? t.aboutYou.inviteLead}</p>
      <Link className="link-button" href="/onboarding?about=edit" data-testid="about-edit">
        {sentence ? t.aboutYou.edit : t.aboutYou.invite}
      </Link>
    </section>
  );
}
