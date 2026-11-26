import type { Metadata } from 'next';
import { Stats } from '../../../components/Stats.tsx';
import { t } from '../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.statsTitle };

export default function StatsPage() {
  return (
    <>
      <section className="hero" aria-labelledby="stats-title">
        <p className="eyebrow">{t.nav.stats}</p>
        <h1 className="page-title" id="stats-title">
          {t.stats.title}
        </h1>
        <p className="lead">{t.stats.lead}</p>
      </section>
      <Stats />
    </>
  );
}
