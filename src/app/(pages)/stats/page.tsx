import type { Metadata } from 'next';
import { BackLink } from '../../../components/BackLink.tsx';
import { Stats } from '../../../components/Stats.tsx';
import { t } from '../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.statsTitle };

export default function StatsPage() {
  return (
    <>
      <BackLink to="you" />
      <section className="hero" aria-labelledby="stats-title">
        <h1 className="page-title" id="stats-title">
          {t.stats.title}
        </h1>
        <p className="lead">{t.stats.lead}</p>
      </section>
      <Stats />
    </>
  );
}
