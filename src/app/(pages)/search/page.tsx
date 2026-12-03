import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { SearchResults } from '../../../components/SearchResults.tsx';
import { t } from '../../../i18n/index.ts';
import { cleanQuery, searchTitles } from '../../../server/api.ts';
import { getRuntime } from '../../../server/runtime.ts';
import { onlyClosest } from '../../../server/search.ts';
import { COOKIE_NAME, readCookie, verifyProfileId } from '../../../server/session.ts';

export const metadata: Metadata = { title: t.meta.searchTitle };
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The results render on the server, so the header form works without JavaScript. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const raw = (await searchParams).q;
  const query = cleanQuery(Array.isArray(raw) ? raw[0] : raw);
  const rt = await getRuntime();
  const profileId = verifyProfileId(readCookie((await headers()).get('cookie'), COOKIE_NAME), rt.cookieSecret);
  const results = await searchTitles(rt, profileId, query);
  return (
    <>
      <section className="hero" aria-labelledby="search-title">
        <p className="eyebrow">{t.search.open}</p>
        <h1 className="page-title" id="search-title">
          {t.search.title}
        </h1>
        <p className="lead">{t.search.lead}</p>
      </section>
      <SearchResults initialQuery={query} initialResults={results} initialClosest={onlyClosest(results)} />
    </>
  );
}
