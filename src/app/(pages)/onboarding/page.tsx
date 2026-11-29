import type { Metadata } from 'next';
import { Onboarding } from '../../../components/Onboarding.tsx';
import { t } from '../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.onboardingTitle };

export default function OnboardingPage() {
  return (
    <>
      <section className="hero hero-compact" aria-labelledby="onboarding-title">
        <p className="eyebrow">{t.nav.taste}</p>
        <h1 className="page-title" id="onboarding-title">
          {t.onboarding.title}
        </h1>
        <p className="lead">{t.onboarding.lead}</p>
      </section>
      <Onboarding />
    </>
  );
}
