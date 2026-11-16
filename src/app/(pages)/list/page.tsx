import type { Metadata } from 'next';
import { ProfileLists } from '../../../components/ProfileLists.tsx';
import { t } from '../../../i18n/index.ts';

export const metadata: Metadata = { title: t.meta.listTitle };

export default function WatchlistPage() {
  return (
    <>
      <section className="hero" aria-labelledby="list-title">
        <p className="eyebrow">{t.nav.list}</p>
        <h1 className="page-title" id="list-title">
          {t.lists.watchlistTitle}
        </h1>
        <p className="lead">{t.lists.watchlistLead}</p>
      </section>
      <ProfileLists mode="watchlist" />
    </>
  );
}
