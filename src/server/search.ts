import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { filmEffective, seriesEffective } from './overrides.ts';

/**
 * The title index: every title and every stored person, normalised once per server process.
 * The runtime rebuilds it after an admin change to the catalog; the setup scripts run with the
 * server stopped. A linear scan over it answers a query in a few milliseconds.
 */

/** How a title was found, best first. An alternate title (`film.alt_keys`) matches only whole or as a prefix, below the title. */
const MATCH_TIERS = ['exact', 'prefix', 'alt-exact', 'alt-prefix', 'word', 'contains', 'fuzzy'] as const;
/** Indices into `MATCH_TIERS`. */
const [EXACT, PREFIX, ALT_EXACT, ALT_PREFIX, WORD, CONTAINS, FUZZY] = [0, 1, 2, 3, 4, 5, 6] as const;
type Match = (typeof MATCH_TIERS)[number] | 'person';
export type Role = 'director' | 'cast';

/** The longest query that is read; the rest is cut. */
export const MAX_QUERY = 100;
const MIN_QUERY = 2;
const MIN_CONTAINS = 3;
const MIN_FUZZY = 4;
const MIN_PERSON = 3;
/** pg_trgm's default similarity threshold. */
const FUZZY_MIN_SIMILARITY = 0.3;
const MAX_PEOPLE = 2;
const FILMS_PER_PERSON = 6;

const FOLD: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', æ: 'ae', œ: 'oe', ß: 'ss', '&': ' and ' };
const ARTICLE = /^(?:the|a|an) (?=\S)/;
/** Leading articles of an original title: English, French, Spanish, Italian, German and Portuguese. */
const ALT_ARTICLE = /^(?:the|a|an|le|la|les|un|une|el|los|las|una|il|lo|gli|uno|der|die|das|ein|eine|o|os|as|um|uma) (?=\S)/;

/**
 * The search key of a title, a name or a query: accents, case and punctuation removed, "&" read
 * as "and", apostrophes dropped without a space ("kiki's" is "kikis").
 */
export function normalizeTitle(text: string): string {
  // Lower case before and after the decomposition: either one can bring back a capital or a mark.
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[øłđæœß&]/g, (c) => FOLD[c]!)
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** A key without its leading English article, when a word remains after it. */
export const bareOf = (key: string) => key.replace(ARTICLE, '');
/** An alternate key without its leading article in one of the `ALT_ARTICLE` languages. */
const altBareOf = (key: string) => key.replace(ALT_ARTICLE, '');

/** The trigrams of a key as pg_trgm builds them: each word padded with two spaces before and one after. */
export function trigrams(key: string): Set<string> {
  const out = new Set<string>();
  for (const word of key.split(' ')) {
    if (!word) continue;
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  }
  return out;
}

/** pg_trgm similarity of two keys: shared trigrams over all trigrams. */
export function trigramSimilarity(a: string, b: string): number {
  return jaccard(trigrams(a), trigrams(b));
}

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  if (small.size === 0) return 0;
  let shared = 0;
  for (const g of small) if (large.has(g)) shared++;
  return shared / (a.size + b.size - shared);
}

export type TitleKind = 'film' | 'series';

export type TitleRow = {
  id: string;
  kind: TitleKind;
  title: string;
  /** The release year of a film, the first year of a series; null or none: not known. */
  year?: number | null;
  sitelinks: number;
  /** The stored acclaim of a film (`film.quality`); none for a series. */
  quality?: number | null;
  embedded: boolean;
  /** Hidden in the admin: found only by the admin search. */
  hidden: boolean;
  /** The film's original titles and original-language labels, folded (`film.alt_keys`); none for a series. */
  altKeys?: readonly string[] | null;
};

export type CreditRow = {
  personId: string;
  name: string;
  filmId: string;
  role: Role;
};

export interface TitleEntry extends TitleRow {
  key: string;
  bare: string;
  /** " " + key, so a word start is a substring search. */
  spaced: string;
  /** The trigrams of `bare`. */
  grams: Set<string>;
  qid: number;
  /** The place in the one popularity order of all titles, 0 first (`rankTitles`). */
  rank: number;
  /** The alternate keys, each also without its leading article. */
  alts: Array<{ key: string; bare: string }>;
}

export interface PersonEntry {
  id: string;
  name: string;
  key: string;
  spaced: string;
  /** The person's films, the best-known first; directing wins over acting in the same film. */
  films: Array<{ entry: TitleEntry; role: Role }>;
}

export interface SearchIndex {
  titles: TitleEntry[];
  people: PersonEntry[];
}

/** The popularity order of titles, for search, typed text and the admin's list by title. */
export const byRank = (a: TitleEntry, b: TitleEntry) => a.rank - b.rank;

const byFame = (a: TitleEntry, b: TitleEntry) => b.sitelinks - a.sitelinks || a.qid - b.qid;
const byAcclaim = (a: TitleEntry, b: TitleEntry) => (b.quality ?? -Infinity) - (a.quality ?? -Infinity) || byFame(a, b);

/**
 * Sets each title's rank: by sitelinks, then by QID. Films with equal titles share out the places
 * they hold in that order: those within 10% of the group's most sitelinks go first, by acclaim,
 * then the others by sitelinks. A comparison of two films with a tolerance is not transitive, so
 * the order is computed once per group. A hidden film or a series keeps its place by sitelinks
 * and does not count in a group.
 */
function rankTitles(entries: readonly TitleEntry[]): void {
  const groups = new Map<string, TitleEntry[]>();
  [...entries].sort(byFame).forEach((e, i) => {
    e.rank = i;
    if (e.kind !== 'film' || e.hidden) return;
    const group = groups.get(e.key);
    if (group) group.push(e);
    else groups.set(e.key, [e]);
  });
  for (const group of groups.values()) {
    const near = group.filter((e) => e.sitelinks * 10 >= group[0]!.sitelinks * 9);
    const places = near.map((e) => e.rank);
    near.sort(byAcclaim).forEach((e, i) => (e.rank = places[i]!));
  }
}

export function buildIndex(titles: readonly TitleRow[], credits: readonly CreditRow[]): SearchIndex {
  const entries = titles.map((t): TitleEntry => {
    const key = normalizeTitle(t.title);
    const bare = bareOf(key);
    const alts = [...new Set((t.altKeys ?? []).map(normalizeTitle))].filter(Boolean).map((k) => ({ key: k, bare: altBareOf(k) }));
    return { ...t, key, bare, spaced: ` ${key}`, grams: trigrams(bare), qid: Number(t.id.slice(1)), rank: 0, alts };
  });
  rankTitles(entries);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const people = new Map<string, { id: string; name: string; roles: Map<string, Role> }>();
  for (const c of credits) {
    const entry = byId.get(c.filmId);
    if (!entry) continue;
    let p = people.get(c.personId);
    if (!p) people.set(c.personId, (p = { id: c.personId, name: c.name, roles: new Map() }));
    if (p.roles.get(c.filmId) !== 'director') p.roles.set(c.filmId, c.role);
  }
  const list = [...people.values()].map((p): PersonEntry => {
    const key = normalizeTitle(p.name);
    const films = [...p.roles].map(([id, role]) => ({ entry: byId.get(id)!, role })).sort((a, b) => byRank(a.entry, b.entry));
    return { id: p.id, name: p.name, key, spaced: ` ${key}`, films };
  });
  return { titles: entries, people: list.filter((p) => p.key) };
}

export interface Hit {
  id: string;
  kind: TitleKind;
  match: Match;
  via?: { personId: string; name: string; role: Role };
}

interface QueryOptions {
  limit: number;
  /** Only films with an embedding: the films the engine can use as a seed or a taste mark. Never a series. */
  embeddedOnly?: boolean;
  /** Add the films of people whose name matches. */
  people?: boolean;
  /** Also titles hidden in the admin (the admin search only). */
  includeHidden?: boolean;
  /** Only these titles. The others stay out before the limit counts. */
  only?: ReadonlySet<string>;
}

/** The query as the index reads it: normalised and cut to `MAX_QUERY` characters. */
const queryKey = (q: string) => normalizeTitle(q.slice(0, MAX_QUERY));

/**
 * The tier of a title for a query, or -1. Fuzzy hits also return their similarity. An alternate
 * key is exact when it is the query, and a prefix when it or its form without a leading article
 * starts with the query ("salaire de la peur" for "le salaire de la peur").
 */
function tierOf(e: TitleEntry, qk: string, qb: string, qGrams: Set<string>): { tier: number; sim: number } {
  if (e.key === qk || e.key === qb || e.bare === qk || e.bare === qb) return { tier: EXACT, sim: 1 };
  if (e.key.startsWith(qk) || e.bare.startsWith(qk) || e.key.startsWith(qb) || e.bare.startsWith(qb)) return { tier: PREFIX, sim: 1 };
  if (e.alts.some((a) => a.key === qk || a.key === qb)) return { tier: ALT_EXACT, sim: 1 };
  if (e.alts.some((a) => a.key.startsWith(qk) || a.bare.startsWith(qk) || a.key.startsWith(qb) || a.bare.startsWith(qb))) return { tier: ALT_PREFIX, sim: 1 };
  if (e.spaced.includes(` ${qk}`)) return { tier: WORD, sim: 1 };
  if (qk.length >= MIN_CONTAINS && e.key.includes(qk)) return { tier: CONTAINS, sim: 1 };
  // The similarity can reach the threshold only when the smaller trigram set is big enough.
  if (qk.length >= MIN_FUZZY && Math.min(e.grams.size, qGrams.size) >= FUZZY_MIN_SIMILARITY * Math.max(e.grams.size, qGrams.size)) {
    const sim = jaccard(e.grams, qGrams);
    if (sim >= FUZZY_MIN_SIMILARITY) return { tier: FUZZY, sim };
  }
  return { tier: -1, sim: 0 };
}

/** A key that ends in a year of the cinema, after more than an article: "the conversation 1974". */
const DATED_RE = /^(?!(?:the|a|an) \d+$)(.+) ((?:18|19|20)\d\d)$/;

/**
 * The titles a key names with their year: "the conversation 1974" is The Conversation of 1974. A
 * title must be the words before the year, or start with them at a word end, and have exactly that
 * year. A title can itself end in a number ("Blade Runner 2049", "1917"), so a caller asks this
 * only when the whole key names no title.
 */
export function datedTitles(entries: readonly TitleEntry[], key: string, wanted: (e: TitleEntry) => boolean = () => true): Array<{ e: TitleEntry; tier: number }> {
  const [, title, year] = key.match(DATED_RE) ?? [];
  if (!title) return [];
  const keys = [title, bareOf(title)];
  const is = (k: string) => keys.includes(k);
  const starts = (k: string) => keys.some((q) => k.startsWith(`${q} `));
  return entries.flatMap((e) => {
    if (e.year !== Number(year) || !wanted(e)) return [];
    const own = [e.key, e.bare];
    const alts = e.alts.flatMap((a) => [a.key, a.bare]);
    const tier = own.some(is) ? EXACT : own.some(starts) ? PREFIX : alts.some(is) ? ALT_EXACT : alts.some(starts) ? ALT_PREFIX : -1;
    return tier < 0 ? [] : [{ e, tier }];
  });
}

/** The people with their films in `only`, without those who have none there; all as they are without `only`. */
const peopleIn = (people: readonly PersonEntry[], only?: ReadonlySet<string>): readonly PersonEntry[] =>
  only ? people.map((p) => ({ ...p, films: p.films.filter(({ entry }) => only.has(entry.id)) })).filter((p) => p.films.length > 0) : people;

/** Up to two people whose name is the query or has a word that starts with it; the most credited first. With `only`, only those films count. */
function matchingPeople(index: SearchIndex, qk: string, only?: ReadonlySet<string>): PersonEntry[] {
  const named = index.people.filter((p) => p.spaced.includes(` ${qk}`));
  return peopleIn(named, only)
    .map((p) => ({ p, tier: p.key === qk ? 0 : 1 }))
    .sort((a, b) => a.tier - b.tier || b.p.films.length - a.p.films.length || a.p.name.localeCompare(b.p.name))
    .slice(0, MAX_PEOPLE)
    .map(({ p }) => p);
}

/** A person as Search lists them: the number of their films, and what they did in most of them. */
export interface PersonHit {
  id: string;
  name: string;
  role: Role;
  films: number;
}

/** The person's films that are not hidden, the best-known first. */
const shownFilms = (p: PersonEntry) => p.films.filter(({ entry }) => entry.kind === 'film' && !entry.hidden);

function personHit(p: PersonEntry): PersonHit {
  const films = shownFilms(p);
  return { id: p.id, name: p.name, role: films.filter((f) => f.role === 'director').length * 2 >= films.length ? 'director' : 'cast', films: films.length };
}

/** The people `queryIndex` takes films from for `q`, without those who have no film to show (in `only`, when given). */
export function queryPeople(index: SearchIndex, q: string, only?: ReadonlySet<string>): PersonHit[] {
  const qk = queryKey(q);
  return qk.length < MIN_PERSON ? [] : matchingPeople(index, qk, only).map(personHit).filter((p) => p.films > 0);
}

/** One person and the hits of all their films, or null for an unknown id. With `only`, those films alone, and a person with none is unknown. */
export function personFilms(index: SearchIndex, id: string, only?: ReadonlySet<string>): { person: PersonHit; hits: Hit[] } | null {
  const [p] = peopleIn(index.people.filter((x) => x.id === id), only);
  return p ? { person: personHit(p), hits: shownFilms(p).map(({ entry, role }) => ({ id: entry.id, kind: entry.kind, match: 'person', via: { personId: p.id, name: p.name, role } })) } : null;
}

/**
 * Titles that match `q`, ranked by match tier (fuzzy hits by similarity), then by popularity
 * (`rankTitles`). The best-known films of up to two people whose name matches come after the title
 * hits and before the fuzzy ones: a name typed in full is a stronger match than a title one typo away.
 * A query that no title starts with is also read as a title and its year (`datedTitles`); those
 * films lead, and the closest titles stay after them.
 */
export function queryIndex(index: SearchIndex, q: string, opts: QueryOptions): Hit[] {
  const qk = queryKey(q);
  if (qk.length < MIN_QUERY) return [];
  // "a b" or "the x" without its article is one letter, which would prefix-match half the catalog.
  const stripped = bareOf(qk);
  const qb = stripped.length < MIN_QUERY ? qk : stripped;
  const qGrams = trigrams(qb);
  const wanted = (e: TitleEntry) => (!opts.embeddedOnly || e.embedded) && (!e.hidden || !!opts.includeHidden) && (!opts.only || opts.only.has(e.id));
  let found: Array<{ e: TitleEntry; tier: number; sim: number }> = [];
  for (const e of index.titles) {
    if (!wanted(e)) continue;
    const { tier, sim } = tierOf(e, qk, qb, qGrams);
    if (tier >= 0) found.push({ e, tier, sim });
  }
  if (!found.some((f) => f.tier <= ALT_PREFIX)) {
    const dated = new Map(datedTitles(index.titles, qk, wanted).map(({ e, tier }) => [e.id, { e, tier, sim: 1 }]));
    found = [...dated.values(), ...found.filter((f) => !dated.has(f.e.id))];
  }
  found.sort((a, b) => a.tier - b.tier || b.sim - a.sim || byRank(a.e, b.e));
  const fuzzyFrom = found.findIndex((f) => MATCH_TIERS[f.tier] === 'fuzzy');
  const titleHits = found.map(({ e, tier }): Hit => ({ id: e.id, kind: e.kind, match: MATCH_TIERS[tier]! }));
  const strong = fuzzyFrom < 0 ? titleHits : titleHits.slice(0, fuzzyFrom);
  const fuzzy = fuzzyFrom < 0 ? [] : titleHits.slice(fuzzyFrom);

  const personHits: Hit[] = [];
  if (opts.people && qk.length >= MIN_PERSON && strong.length < opts.limit) {
    for (const p of matchingPeople(index, qk, opts.only)) {
      for (const { entry, role } of p.films.filter((f) => wanted(f.entry)).slice(0, FILMS_PER_PERSON)) {
        personHits.push({ id: entry.id, kind: entry.kind, match: 'person', via: { personId: p.id, name: p.name, role } });
      }
    }
  }
  const seen = new Set<string>();
  const hits: Hit[] = [];
  for (const hit of [...strong, ...personHits, ...fuzzy]) {
    if (hits.length >= opts.limit) break;
    if (seen.has(hit.id)) continue;
    seen.add(hit.id);
    hits.push(hit);
  }
  return hits;
}

const REAL_MATCHES: ReadonlySet<Match> = new Set(['exact', 'prefix', 'alt-exact', 'alt-prefix']);

/**
 * True when the hits hold titles and none of them, by its title or an alternate title, is the
 * query or starts with it: they are only the closest titles, and the screen says so ("No film
 * called …"). Person hits alone are not.
 */
export const onlyClosest = (hits: ReadonlyArray<Pick<Hit, 'match'>>): boolean => hits.some((h) => h.match !== 'person') && !hits.some((h) => REAL_MATCHES.has(h.match));

/** Reads every film, every series and every credited person from the catalog and builds the index. */
export async function loadIndex(db: Db): Promise<SearchIndex> {
  const [titles, credits] = await Promise.all([
    db.execute<TitleRow>(sql`
      select f.id, 'film' as kind, f.title, f.year, f.sitelinks, f.quality, (e.film_id is not null) as embedded, f.hidden, f.alt_keys as "altKeys"
      from ${filmEffective} f left join film_embedding e on e.film_id = f.id
      union all
      select id, 'series', title, start_year, sitelinks, null, false, hidden, null from ${seriesEffective} s`),
    db.execute<CreditRow>(sql`
      select p.id as "personId", p.name, c.film_id as "filmId", c.role from (
        select id as film_id, unnest(director_qids) as person_id, 'director' as role from film
        union all
        select id, unnest(cast_qids), 'cast' from film
        union all
        select id, unnest(cast_qids), 'cast' from tv_series
      ) c join person p on p.id = c.person_id`),
  ]);
  return buildIndex(titles.rows, credits.rows);
}
