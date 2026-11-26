/** Rebuild offline: node_modules/.bin/tsx e2e/fixtures/build-admin-http.ts.
 * Recorded unit-test answers use synthetic ids/titles so adds never replace fixture catalog rows.
 * No database, server or real fetch is used. Missing requests fail closed in fixtureFetch.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { readFixture, readFixtureSeries } from '../../src/db/load-fixture.ts';
import type { FixtureEntry } from '../../src/data/fixture-fetch.ts';
import { networkFetch } from '../../src/data/wikidata/__tests__/fixtures/one-title-network.ts';
import { createWikidataClient } from '../../src/data/wikidata/client.ts';
import { labelsFor } from '../../src/data/wikidata/ingest.ts';
import { fetchTitle } from '../../src/data/wikidata/one-title.ts';
import { createWikidataSearch } from '../../src/data/wikidata/search.ts';
import { createWikipediaClient } from '../../src/data/wikipedia/client.ts';

const replacements = [['Q105598', 'Q900000601'], ['Q1079', 'Q900000602'], ['Die Hard', 'Die Hard Fixture'], ['Breaking Bad', 'Breaking Bad Fixture']] as const;
const translate = (s: string, reverse = false) => replacements.reduce((s, [a, b]) => s.replaceAll(reverse ? b : a, reverse ? a : b), s);
const entries = new Map<string, FixtureEntry>();
const recorded = networkFetch();
const capture: typeof fetch = async (input, init) => {
  const url = String(input);
  const parsed = new URL(url);
  for (const [k, v] of parsed.searchParams) parsed.searchParams.set(k, translate(v, true));
  const body = typeof init?.body === 'string' ? init.body : undefined;
  const params = body ? new URLSearchParams(body) : null;
  if (params) for (const [k, v] of params) params.set(k, translate(v, true));
  let answer: unknown;
  if (parsed.searchParams.get('search') === 'Q1079') {
    answer = { search: [{ id: 'Q1079', label: 'Breaking Bad', description: 'American television series' }] };
  } else if (parsed.searchParams.get('prop') === 'pageprops' && parsed.searchParams.get('titles') === 'Breaking Bad') {
    answer = { query: { pages: [{ title: 'Breaking Bad', pageprops: { wikibase_item: 'Q1079' } }] } };
  } else answer = await (await recorded(parsed.href, { ...init, body: params?.toString() })).json();
  const result: unknown = JSON.parse(translate(JSON.stringify(answer)));
  const entry: FixtureEntry = { method: init?.method ?? 'GET', url, ...(body ? { bodyHash: createHash('sha256').update(body).digest('hex') } : {}), status: 200, body: result };
  entries.set(`${entry.method} ${url} ${entry.bodyHash ?? ''}`, entry);
  return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } });
};
const knownPeople = new Set([...readFixture().flatMap((f) => f.director_qids), ...readFixtureSeries().flatMap((s) => s.cast.map((p) => p.id))]);
const knownGenres = new Set<string>();
const wd = createWikidataClient({ fetch: capture, cacheDir: null });
for (const qid of ['Q900000601', 'Q900000602']) {
  const title = await fetchTitle(wd, wd, qid, new Date('2026-11-26T00:00:00Z'));
  const row = title.film ?? title.series!;
  const directors = title.film?.directorQids ?? [];
  const people = [...new Set([...directors, ...(row.castQids ?? [])])];
  await labelsFor(wd, people); // Preview order.
  // The fixture catalog stores directors and series cast, but no genre rows.
  // Record before and after each add; labels remain after a title is deleted.
  for (const [ids, known] of [[people, knownPeople], [row.genreQids ?? [], knownGenres]] as const) {
    const missing = [...ids].filter((id) => !known.has(id)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    await labelsFor(wd, missing);
    for (const id of ids) known.add(id);
  }
}
const search = createWikidataSearch({ fetch: capture, intervalMs: 0 });
await search.search('Die Hard Fixture');
await search.search('Q900000601', 5);
await search.search('Q900000602', 5);
const wp = createWikipediaClient({ fetch: capture, cacheDir: null, plotCacheDir: null });
await wp.leads(['Die Hard Fixture']);
await wp.plot('Die Hard Fixture');
await wp.wikibaseItem('Breaking Bad Fixture');
writeFileSync(new URL('./admin-http.json', import.meta.url), JSON.stringify([...entries.values()], null, 2) + '\n');
console.log(`Wrote ${entries.size} offline HTTP fixtures.`);
