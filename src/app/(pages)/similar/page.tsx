import type { Metadata } from 'next';
import { SimilarFilms } from '../../../components/SimilarFilms.tsx';
import { t } from '../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.similarTitle };

export default function SimilarPage() {
  return (
    <>
      <section className="hero" aria-labelledby="similar-title">
        <p className="eyebrow">{t.nav.similar}</p>
        <h1 className="page-title" id="similar-title">
          {t.similar.title}
        </h1>
        <p className="lead">{t.similar.lead}</p>
      </section>
      <SimilarFilms />
    </>
  );
}
