import type { Metadata } from 'next';
import { BackLink } from '../../../../components/BackLink.tsx';
import { HiddenFilms } from '../../../../components/HiddenFilms.tsx';
import { t } from '../../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.hiddenTitle };

export default function HiddenFilmsPage() {
  return (
    <>
      <BackLink to="you" />
      <section className="hero" aria-labelledby="hidden-title">
        <h1 className="page-title" id="hidden-title">
          {t.hidden.title}
        </h1>
        <p className="lead">{t.hidden.lead}</p>
      </section>
      <HiddenFilms />
    </>
  );
}
