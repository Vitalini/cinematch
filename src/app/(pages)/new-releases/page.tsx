import type { Metadata } from 'next';
import Link from 'next/link';
import { Bridge } from '../../../components/Bridge.tsx';
import { ReleaseList } from '../../../components/ReleaseList.tsx';
import { releasesHref } from '../../../components/releases-href.ts';
import { t } from '../../../i18n/index.ts';
import { RELEASE_COMPANIES } from '../../../server/releases.ts';

type Props = { searchParams: Promise<{ view?: string | string[]; company?: string | string[] }> };

export const metadata: Metadata = { title: t.meta.releasesTitle };

/** The address holds the view and a chosen company; any other value opens the recent films, for the company of the answers. */
export default async function NewReleasesPage({ searchParams }: Props) {
  const asked = await searchParams;
  const view = asked.view === 'soon' ? 'soon' : 'now';
  const company = RELEASE_COMPANIES.find((c) => c === asked.company);
  return (
    <div className="release-page release-films">
      <Bridge />
      <h1 className="page-title" id="releases-title" tabIndex={-1}>
        {t.releases.title}
      </h1>
      <nav className="view-switch" aria-label={t.releases.views.label}>
        {(['now', 'soon'] as const).map((v) => (
          <Link key={v} href={releasesHref(v, company)} aria-current={v === view ? 'page' : undefined}>
            {t.releases.views[v]}
          </Link>
        ))}
      </nav>
      <ReleaseList key={`${view} ${company}`} view={view} company={company} />
    </div>
  );
}
