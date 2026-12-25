import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { SearchResults } from '../../../components/SearchResults.tsx';
import { t } from '../../../i18n/index.ts';
import { cleanQuery, lovedSeeds, searchPerson, searchTitles } from '../../../server/api.ts';
import { getRuntime } from '../../../server/runtime.ts';
import { COOKIE_NAME, readCookie, verifyProfileId } from '../../../server/session.ts';

export const metadata: Metadata = { title: t.meta.searchTitle };
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const one = (raw?: string | string[]) => (Array.isArray(raw) ? raw[0] : raw);

/** The answer renders on the server, so the form works without JavaScript. `?person=<id>` shows one person's films. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; person?: string | string[] }> }) {
  const params = await searchParams;
  const rt = await getRuntime();
  const profileId = verifyProfileId(readCookie((await headers()).get('cookie'), COOKIE_NAME), rt.cookieSecret);
  const personId = one(params.person);
  const [person, loved] = await Promise.all([personId ? searchPerson(rt, profileId, personId) : null, lovedSeeds(rt, profileId)]);
  const answer = person ? { query: '', results: person.results, people: [], closest: false } : await searchTitles(rt, profileId, cleanQuery(one(params.q)));
  return (
    <div className="library">
      <section className="hero hero-compact" aria-labelledby="search-title">
        <h1 className="page-title" id="search-title">
          {t.search.title}
        </h1>
      </section>
      {/* Every visit starts anew: the address of the open page changes as the person types. */}
      <SearchResults key={randomUUID()} initial={answer} person={person?.person} loved={loved} />
    </div>
  );
}
