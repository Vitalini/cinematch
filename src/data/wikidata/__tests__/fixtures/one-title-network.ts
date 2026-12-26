import { readFileSync } from 'node:fs';
import type { Row, WikidataClient } from '../../client.ts';

/**
 * Recorded answers for adding one title: Die Hard (a film, from the recorded ingest responses),
 * Breaking Bad (a series), a season item and a person. `wikidataStub` answers SPARQL by query
 * kind; `networkFetch` serves the same answers, plus Wikipedia and the Wikidata search API, as a
 * `fetch`.
 */
const recorded = JSON.parse(readFileSync(new URL('./wdqs-recorded.json', import.meta.url), 'utf8')) as Record<string, Row[]>;

export const FILM = 'Q105598';
export const SERIES = 'Q1079';
export const SEASON = 'Q900000501';
export const PERSON = 'Q42';

const CLASSES: Row[] = [
  { item: FILM, class: 'Q11424', classLabel: 'film' },
  { item: SERIES, class: 'Q5398426', classLabel: 'television series' },
  { item: SEASON, class: 'Q3464665', classLabel: 'television series season' },
  { item: PERSON, class: 'Q5', classLabel: 'human' },
];
const ENTRIES: Row[] = [
  { film: FILM, sl: '78', title: 'Die Hard', dur: '131' },
  { film: SERIES, sl: '95', title: 'Breaking Bad' },
  { film: SEASON, sl: '12', title: 'Breaking Bad (season 2)' },
  { film: PERSON, sl: '150', title: 'Douglas Adams' },
];
const SERIES_CORE: Row[] = [{ s: SERIES, labelEn: 'Breaking Bad', start: '2008-01-20T00:00:00Z', end: '2013-09-29T00:00:00Z', seasons: '5', episodes: '62', runtimes: '47', classes: 'Q5398426', imdbId: 'tt0903747', revid: '100' }];
const SERIES_RELATIONS: Row[] = [
  { s: SERIES, kind: 'genre', value: 'Q1366112' },
  { s: SERIES, kind: 'cast', value: 'Q23547', ord: '1' },
];
const ALT_TITLES: Row[] = [
  { film: FILM, value: 'Die Hard' },
  { film: FILM, value: 'Stirb langsam' },
];
const EXTRA_LABELS: Row[] = [
  { item: 'Q23547', labelEn: 'Bryan Cranston' },
  { item: 'Q1366112', labelEn: 'drama television series' },
];

const has = (q: string, id: string) => q.includes(`wd:${id} `) || q.includes(`wd:${id} }`);
const pick = (rows: Row[], q: string, key: string) => rows.filter((r) => has(q, r[key]!));

export function answer(q: string): Row[] {
  if (q.includes('wdt:P31 ?class')) return pick(CLASSES, q, 'item');
  if (q.includes('wikibase:sitelinks ?sl') && q.includes('VALUES ?film')) return pick(ENTRIES, q, 'film');
  if (q.includes('VALUES ?root')) return recorded.closure!;
  // None of the recorded films is typed an animated or anime film.
  if (q.includes('VALUES ?animatedClass')) return [];
  if (q.includes('wdt:P1476')) return pick(ALT_TITLES, q, 'film');
  if (q.includes('?labelEn') && q.includes('VALUES ?item')) return pick([...recorded.labels!, ...EXTRA_LABELS], q, 'item');
  if (q.includes('?runtimes')) return pick(SERIES_CORE, q, 's');
  if (q.includes('BIND("voice"')) return pick(SERIES_RELATIONS, q, 's');
  if (q.includes('BIND("genre"')) return pick(recorded.relations!, q, 'film');
  if (q.includes('p:P166')) return pick(recorded.awards!, q, 'film');
  if (q.includes('p:P495')) return pick(recorded.origins!, q, 'film');
  if (q.includes('p:P444')) return pick(recorded.reviews!, q, 'film');
  if (q.includes('?firstDate')) return pick(recorded.core!, q, 'film');
  throw new Error(`unexpected query: ${q.slice(0, 80)}`);
}

export function wikidataStub(): WikidataClient & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(q) {
      queries.push(q);
      return answer(q);
    },
  };
}

const LEAD = 'Die Hard is a 1988 American action film directed by John McTiernan. ' + 'It follows a New York detective who takes on armed men in a Los Angeles tower on Christmas Eve. '.repeat(4);
const PLOT = '== Plot ==\n' + 'John McClane arrives at the Nakatomi Plaza to meet his estranged wife and is caught in a heist. '.repeat(6);
const SEARCH = [
  { id: FILM, label: 'Die Hard', description: '1988 film directed by John McTiernan' },
  { id: 'Q1191442', label: 'Die Hard 2', description: '1990 film' },
];

const bindings = (rows: Row[]) => ({ results: { bindings: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { type: 'literal', value: v }]))) } });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

/** Every outbound request of the add-title flow; anything else throws, so a test never reaches the network. */
export function networkFetch(): typeof fetch & { urls: string[] } {
  const urls: string[] = [];
  const f = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    urls.push(url.href);
    if (url.hostname === 'query.wikidata.org') return ok(bindings(answer(new URLSearchParams(String(init?.body)).get('query')!)));
    const p = url.searchParams;
    if (url.hostname === 'www.wikidata.org' && p.get('action') === 'wbsearchentities') {
      const s = p.get('search')!.toLowerCase();
      return ok({ search: SEARCH.filter((h) => h.id.toLowerCase() === s || h.label.toLowerCase().includes(s)) });
    }
    if (url.hostname === 'en.wikipedia.org') {
      const title = p.get('titles')!;
      if (p.get('prop') === 'pageprops') return ok({ query: { pages: [{ title, pageprops: title === 'Die Hard' ? { wikibase_item: FILM } : {} }] } });
      const extract = p.get('exintro') ? LEAD : `${LEAD}\n\n${PLOT}`;
      return ok({ query: { pages: [{ title, extract, lastrevid: 1 }] } });
    }
    throw new Error(`unexpected request: ${url.href}`);
  };
  return Object.assign(f as typeof fetch, { urls });
}
