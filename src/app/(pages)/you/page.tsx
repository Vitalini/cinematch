import type { Metadata } from 'next';
import { You } from '../../../components/You.tsx';
import { t } from '../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.youTitle };

export default function YouPage() {
  return (
    <div className="you-page you-a">
      <section className="hero" aria-labelledby="you-title">
        <h1 className="page-title" id="you-title">
          {t.nav.you}
        </h1>
      </section>
      <You />
    </div>
  );
}
