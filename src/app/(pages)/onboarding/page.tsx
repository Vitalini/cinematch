import type { Metadata } from 'next';
import { Onboarding } from '../../../components/Onboarding.tsx';
import { t } from '../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.onboardingTitle };

/** The Taste page. Its head is part of `Onboarding`: the Taste head with the grid, the About you head with the form. */
export default function OnboardingPage() {
  return <Onboarding />;
}
