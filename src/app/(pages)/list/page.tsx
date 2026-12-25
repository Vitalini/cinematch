import type { Metadata } from 'next';
import Link from 'next/link';
import { ProfileLists, type ListView } from '../../../components/ProfileLists.tsx';
import { t } from '../../../i18n/index.ts';

type Props = { searchParams: Promise<{ view?: string | string[] }> };

/** The address holds the view; any other value opens the saved films. */
const viewOf = async ({ searchParams }: Props): Promise<ListView> => ((await searchParams).view === 'history' ? 'history' : 'saved');

const VIEWS: ReadonlyArray<readonly [view: ListView, href: string]> = [
  ['saved', '/list'],
  ['history', '/list?view=history'],
];

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await viewOf(props)) === 'history' ? t.meta.historyTitle : t.meta.listTitle };
}

export default async function ListPage(props: Props) {
  const view = await viewOf(props);
  return (
    <div className="library">
      <section className="hero" aria-labelledby="list-title">
        <h1 className="page-title" id="list-title">
          {t.lists.title}
        </h1>
      </section>
      <nav className="view-switch" aria-label={t.lists.views.label}>
        {VIEWS.map(([v, href]) => (
          <Link key={v} href={href} aria-current={v === view ? 'page' : undefined}>
            {t.lists.views[v]}
          </Link>
        ))}
      </nav>
      <ProfileLists key={view} view={view} />
    </div>
  );
}
