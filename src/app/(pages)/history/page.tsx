import type { Metadata } from 'next';
import { BackLink } from '../../../components/BackLink.tsx';
import { ProfileLists } from '../../../components/ProfileLists.tsx';
import { t } from '../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.historyTitle };

export default function HistoryPage() {
  return (
    <>
      <BackLink to="list" />
      <section className="hero" aria-labelledby="history-title">
        <h1 className="page-title" id="history-title">
          {t.lists.historyTitle}
        </h1>
        <p className="lead">{t.lists.historyLead}</p>
      </section>
      <ProfileLists mode="history" />
    </>
  );
}
