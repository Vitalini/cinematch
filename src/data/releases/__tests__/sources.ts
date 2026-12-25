import { createWikidataClient, type Row } from '../../wikidata/client.ts';
import { GENRE_ROOTS } from '../../wikidata/genres.ts';
import { createWikipediaClient } from '../../wikipedia/client.ts';
import { addDays } from '../window.ts';

export const DAY = '2026-12-24';
const FILM = 'Q11424';
export const DRAMA = GENRE_ROOTS.drama[0]!;

export interface Made {
  id: string;
  title: string;
  class?: string;
  released?: string;
  fields?: string;
  categories?: string[];
  /** Wikidata dates: day, ISO code, P437. */
  dates?: Array<[day: string, iso: string, format?: string]>;
  facts?: Array<[kind: string, value: string]>;
  /** The counts of the article by day. */
  views?: Record<string, number | null>;
}

const json = (body: unknown) => new Response(JSON.stringify(body));

/** Both sources for the given articles. `edit` changes the page records of an answer. */
export function sources(made: Made[], edit: (pages: object[], url: URL) => object[] = (p) => p) {
  const requests: string[] = [];
  const dateRow = (m: Made, [date, iso, format]: [string, string, string?]): Row => ({ film: m.id, kind: 'date', date: `${date}T00:00:00Z`, precision: '11', place: `Q-${iso}`, iso, ...(format && { channel: format }) });
  const answer = (q: string): Row[] => {
    if (q.includes('VALUES ?root')) return Array.from({ length: 200 }, (_, i) => ({ genre: i ? `Q${7_000_000 + i}` : DRAMA, root: DRAMA }));
    if (q.includes('%dated')) return made.filter((m) => m.dates?.some(([d]) => d >= '2026-10-29' && d <= '2027-03-24')).map((m) => ({ film: m.id, title: m.title }));
    return made.filter((m) => q.includes(`wd:${m.id} `)).flatMap((m) => [{ film: m.id, kind: 'class', value: m.class ?? FILM }, { film: m.id, kind: 'revision', value: '9' }, ...(m.facts ?? []).map(([kind, value]) => ({ film: m.id, kind, value })), ...(m.dates ?? []).map((d) => dateRow(m, d))]);
  };
  const stub = (async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === 'query.wikidata.org') {
      const q = new URLSearchParams(String(init!.body)).get('query')!;
      requests.push(q);
      return json({ results: { bindings: answer(q).map((r) => Object.fromEntries(Object.entries(r).map(([k, value]) => [k, { value }]))) } });
    }
    const p = url.searchParams;
    requests.push(url.search);
    if (p.get('list') === 'categorymembers') return json({ query: { categorymembers: p.get('cmtitle') === 'Category:2026 films' ? made.map((m) => ({ title: m.title })) : [] } });
    const pages = p.get('titles')!.split('|').map((title) => {
      const m = made.find((x) => x.title === title);
      if (!m) return { title, missing: true };
      if (p.get('prop') === 'pageviews') return { title, ...(m.views && { pageviews: m.views }) };
      if (p.get('prop') === 'categories') return { title, categories: (m.categories ?? []).map((c) => ({ title: `Category:${c}` })) };
      const content = `{{Infobox film\n| released = ${m.released ?? ''}\n${m.fields ?? ''}}}`;
      return { title, pageprops: { wikibase_item: m.id }, revisions: [{ revid: 7, slots: { main: { content } } }] };
    });
    return json({ query: { pages: edit(pages, url) } });
  }) as typeof fetch;
  const net = { fetch: stub, cacheDir: null };
  return { day: DAY, requests, fetch: stub, wikipedia: createWikipediaClient(net), wikidata: createWikidataClient(net) };
}

/** The same count on each of the 12 days to `last`. */
export const daily = (count: number, last = '2026-12-23'): Record<string, number> => Object.fromEntries(Array.from({ length: 12 }, (_, i) => [addDays(last, -i), count]));

/** A good run: 110 films that came out and 70 to come, all dated by the infobox and half by Wikidata. Q1000 is the most viewed. */
export const goodRun = (): Made[] =>
  Array.from({ length: 180 }, (_, i): Made => {
    const [y, m, d] = i < 110 ? [2026, 12, 4] : [2027, 1, 15];
    const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return { id: `Q${1000 + i}`, title: `Made ${i}`, released: `{{Film date|${y}|${m}|${d}|United States}}`, ...(i % 2 === 0 && { dates: [[day, 'US']] }), views: daily(1000 - i) };
  });
