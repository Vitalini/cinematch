import type { Metadata } from 'next';
import { BackLink } from '../../../../components/BackLink.tsx';
import { ResetProfile } from '../../../../components/ResetProfile.tsx';
import { t } from '../../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.dataTitle };

export default function YourDataPage() {
  return (
    <>
      <BackLink to="you" />
      <section className="hero" aria-labelledby="data-title">
        <h1 className="page-title" id="data-title">
          {t.reset.title}
        </h1>
        <p className="lead">{t.reset.lead}</p>
      </section>
      <ResetProfile />
    </>
  );
}
