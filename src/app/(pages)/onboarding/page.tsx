import type { Metadata } from 'next';
import { Onboarding } from '../../../components/Onboarding.tsx';
import { t } from '../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.onboardingTitle };

/**
 * The Taste page, or with `?about=edit` the About you form. Its head is part of `Onboarding`: the
 * Taste head with the grid, the About you head with the form. The key starts it afresh when only
 * the query changes, so the Taste tab leaves the form.
 */
export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ about?: string | string[] }> }) {
  const editing = (await searchParams).about === 'edit';
  return (
    <div className="library">
      <Onboarding key={String(editing)} editing={editing} />
    </div>
  );
}
