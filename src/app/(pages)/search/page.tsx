import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { SearchResults } from '../../../components/SearchResults.tsx';
import { t } from '../../../i18n/index.ts';
import { lovedSeeds, searchPerson, searchTitles } from '../../../server/api.ts';
import { getRuntime } from '../../../server/runtime.ts';
import { signedProfileId } from '../../../server/session.ts';
import { cleanQuery } from '../../../server/text-limits.ts';

export const metadata: Metadata = { title: t.meta.searchTitle };
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const one = (raw?: string | string[]) => (Array.isArray(raw) ? raw[0] : raw);

/** The answer renders on the server, so the form works without JavaScript. `?person=<id>` shows one person's films. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; person?: string | string[] }> }) {
  const params = await searchParams;
  const rt = await getRuntime();
  const profileId = signedProfileId(rt, { headers: await headers() });
  const personId = one(params.person);
  const [person, loved] = await Promise.all([personId ? searchPerson(rt, profileId, personId) : null, lovedSeeds(rt, profileId)]);
  const answer = person ? { query: '', results: person.results, people: [], closest: false, suitability: person.suitability } : await searchTitles(rt, profileId, cleanQuery(one(params.q)));
  return (
    <div className="library search-a">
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
