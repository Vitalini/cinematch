import type { CriticScore } from '../../db/schema.ts';
import { yearOnly } from '../../engine/fresh.ts';
import type { Row } from './client.ts';

/** Wikidata items the queries rely on. The ingest checks the reviewer labels before it starts. */
export const WD = {
  film: 'Q11424',
  animatedFilm: 'Q202866',
  animeFilm: 'Q20650540',
  filmSeries: 'Q24856',
  minute: 'Q7727',
  rottenTomatoes: 'Q105584',
  metacritic: 'Q150248',
} as const;
export const REVIEWER_LABELS: Record<string, string> = {
  [WD.rottenTomatoes]: 'Rotten Tomatoes',
  [WD.metacritic]: 'Metacritic',
};

/**
 * Classes (P31) of a film. The pool query selects `film` only; animated and anime films join
 * through the explicit id list (`catalog/animated-films.json`), and the admin add takes all three.
 */
export const FILM_CLASSES: readonly string[] = [WD.film, WD.animatedFilm, WD.animeFilm];
/**
 * Classes of a film in a list of releases. Wikidata types most films that are not out yet as a film
 * project; without that class "Coming soon" loses a third of its films. No catalogue query takes it.
 */
export const RELEASE_CLASSES: readonly string[] = [...FILM_CLASSES, 'Q18011172'];
/** The film classes that make a film animated (the `animation` bucket). */
export const ANIMATED_FILM_CLASSES: readonly string[] = [WD.animatedFilm, WD.animeFilm];
/**
 * Studio canons typed film series on Wikidata (Walt Disney Animation Studios, DreamWorks Animation and
 * Studio Ghibli feature films). They are not a series: the series cap falls back to the franchise.
 */
export const NOT_A_SERIES: readonly string[] = ['Q56070713', 'Q26196748', 'Q104830727'];

const values = (qids: readonly string[]) => qids.map((q) => `wd:${q}`).join(' ');
const dateTime = (year: number) => `"${year}-01-01T00:00:00Z"^^xsd:dateTime`;

/**
 * Pool query: films (P31 = film) with a release date in [fromYear, toYear), an English
 * Wikipedia article and a duration in minutes.
 */
export function poolQuery(fromYear: number, toYear: number): string {
  return `SELECT ?film ?sl ?title (MIN(?d) AS ?dur) WHERE {
  ?film wdt:P31 wd:${WD.film}; wdt:P577 ?date.
  FILTER(?date >= ${dateTime(fromYear)} && ?date < ${dateTime(toYear)})
  ?article schema:about ?film; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
  ?film wikibase:sitelinks ?sl.
  ?film p:P2047/psv:P2047 [wikibase:quantityAmount ?d; wikibase:quantityUnit wd:${WD.minute}].
} GROUP BY ?film ?sl ?title`;
}

/**
 * The id-list query: items typed one of `classes` and none of `exclude` (the film class, which the
 * pool query already selects), with a release date in [fromYear, toYear), an English Wikipedia
 * article and a duration in minutes, with their sitelinks. One row per item and class.
 */
export function listQuery(classes: readonly string[], exclude: readonly string[], fromYear: number, toYear: number): string {
  return `SELECT ?film ?cls ?sl ?title (MIN(?d) AS ?dur) WHERE {
  VALUES ?cls { ${values(classes)} }
  ?film wdt:P31 ?cls; wdt:P577 ?date.
  FILTER(?date >= ${dateTime(fromYear)} && ?date < ${dateTime(toYear)})
  FILTER NOT EXISTS { VALUES ?not { ${values(exclude)} } ?film wdt:P31 ?not. }
  ?article schema:about ?film; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
  ?film wikibase:sitelinks ?sl.
  ?film p:P2047/psv:P2047 [wikibase:quantityAmount ?d; wikibase:quantityUnit wd:${WD.minute}].
} GROUP BY ?film ?cls ?sl ?title`;
}

/**
 * The pool fields (sitelinks, English article, duration) of given items, in the shape of the pool
 * query, for refreshing or adding films by id. The duration is optional here.
 */
export function entryQuery(qids: readonly string[]): string {
  return `SELECT ?film ?sl ?title (MIN(?d) AS ?dur) WHERE {
  VALUES ?film { ${values(qids)} }
  ?article schema:about ?film; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
  ?film wikibase:sitelinks ?sl.
  OPTIONAL { ?film p:P2047/psv:P2047 [wikibase:quantityAmount ?d; wikibase:quantityUnit wd:${WD.minute}]. }
} GROUP BY ?film ?sl ?title`;
}

const DATES = `?film p:P577 ?st. ?st a wikibase:BestRank; psv:P577 [wikibase:timeValue ?date; wikibase:timePrecision ?precision].`;

/**
 * Films of every film class with a release in [from, to) (`YYYY-MM-DD`) and an English Wikipedia
 * article: one row per release date, also the dates outside the range, so the reader sees the
 * earliest one. The duration and the label are optional. The named subquery runs first; as a plain
 * subquery the same request hits the server deadline.
 */
export function releasedQuery(from: string, to: string): string {
  return `SELECT ?film ?title ?date ?precision (MIN(?d) AS ?dur) (MIN(?l) AS ?label) WITH {
  SELECT DISTINCT ?film ?title WHERE {
    VALUES ?class { ${values(FILM_CLASSES)} }
    ?film wdt:P31 ?class; wdt:P577 ?any.
    FILTER(?any >= "${from}T00:00:00Z"^^xsd:dateTime && ?any < "${to}T00:00:00Z"^^xsd:dateTime)
    ?article schema:about ?film; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
  }
} AS %released WHERE {
  INCLUDE %released.
  ${DATES}
  OPTIONAL { ?film p:P2047/psv:P2047 [wikibase:quantityAmount ?d; wikibase:quantityUnit wd:${WD.minute}]. }
  OPTIONAL { ?film rdfs:label ?l FILTER(LANG(?l) IN ("en", "mul")) }
} GROUP BY ?film ?title ?date ?precision`;
}

/** Every release date of the given items with its precision. */
export function releaseDatesQuery(qids: readonly string[]): string {
  return `SELECT DISTINCT ?film ?date ?precision WHERE {
  VALUES ?film { ${values(qids)} }
  ${DATES}
}`;
}

const DATED = `?st wikibase:rank ?rank. FILTER(?rank != wikibase:DeprecatedRank)`;

/**
 * Films of every release class with an English Wikipedia article and any release date in [from, to]
 * (`YYYY-MM-DD`, both inclusive), also a date that is not of the best rank. The named subquery runs
 * first, as in `releasedQuery`.
 */
export function datedFilmsQuery(from: string, to: string): string {
  return `SELECT DISTINCT ?film ?title WITH {
  SELECT DISTINCT ?film WHERE {
    ?time wikibase:timeValue ?any.
    FILTER(?any >= "${from}T00:00:00Z"^^xsd:dateTime && ?any <= "${to}T00:00:00Z"^^xsd:dateTime)
    ?st psv:P577 ?time.
    ${DATED}
    ?film p:P577 ?st.
  }
} AS %dated WHERE {
  INCLUDE %dated.
  VALUES ?class { ${values(RELEASE_CLASSES)} }
  ?film wdt:P31 ?class.
  ?article schema:about ?film; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
}`;
}

/**
 * What a list of releases needs of the given items, as (film, kind, value) rows. A row of the kind
 * `date` has no value: it holds one release date with its precision, place, ISO code of the place
 * and channel (P437).
 */
export function releaseFactsQuery(qids: readonly string[]): string {
  return `SELECT DISTINCT ?film ?kind ?value ?date ?precision ?place ?iso ?channel WHERE {
  VALUES ?film { ${values(qids)} }
  {
    ?film p:P577 ?st.
    ${DATED}
    ?st psv:P577 [wikibase:timeValue ?date; wikibase:timePrecision ?precision].
    OPTIONAL { ?st pq:P291 ?place. OPTIONAL { ?place wdt:P297 ?iso } }
    OPTIONAL { ?st pq:P437 ?channel }
    BIND("date" AS ?kind)
  } UNION {
    VALUES ?value { ${values(RELEASE_CLASSES)} }
    ?film wdt:P31 ?value. BIND("class" AS ?kind)
  } UNION {
    ?film wdt:P136 ?value. BIND("genre" AS ?kind)
  } UNION {
    ?film p:P2047/psv:P2047 [wikibase:quantityAmount ?value; wikibase:quantityUnit wd:${WD.minute}]. BIND("runtime" AS ?kind)
  } UNION {
    ?film wdt:P4947 ?value. BIND("tmdb" AS ?kind)
  } UNION {
    ?film schema:version ?value. BIND("revision" AS ?kind)
  } UNION {
    ?film rdfs:label ?value. FILTER(LANG(?value) IN ("en", "mul")) BIND(IF(LANG(?value) = "en", "labelEn", "labelMul") AS ?kind)
  }
}`;
}

/** The given items that are typed an animated or anime film. */
export function animatedQuery(qids: readonly string[]): string {
  return `SELECT DISTINCT ?film WHERE {
  VALUES ?film { ${values(qids)} }
  VALUES ?animatedClass { ${values(ANIMATED_FILM_CLASSES)} }
  ?film wdt:P31 ?animatedClass.
}`;
}

/** Original titles (P1476) and the labels in the film's original language (P364, its code P424). */
export function altTitlesQuery(qids: readonly string[]): string {
  return `SELECT ?film ?value WHERE {
  VALUES ?film { ${values(qids)} }
  { ?film wdt:P1476 ?value. } UNION { ?film wdt:P364 ?lang. ?lang wdt:P424 ?code. ?film rdfs:label ?value. FILTER(LANG(?value) = ?code) }
}`;
}

/**
 * Countries of origin (P495) and original languages (P364) as (film, kind, value) rows. Every
 * statement counts that is not deprecated: `wdt:` would drop the co-producers when one value is preferred.
 */
export function originQuery(qids: readonly string[]): string {
  return `SELECT DISTINCT ?film ?kind ?value WHERE {
  VALUES ?film { ${values(qids)} }
  {
    ?film p:P495 ?st. ?st ps:P495 ?value. BIND("country" AS ?kind)
  } UNION {
    ?film p:P364 ?st. ?st ps:P364 ?value. BIND("language" AS ?kind)
  }
  FILTER(ISIRI(?value))
  FILTER NOT EXISTS { ?st wikibase:rank wikibase:DeprecatedRank }
}`;
}

/** Single-valued facts per film. Aggregates keep the answer deterministic. */
export function coreQuery(qids: readonly string[]): string {
  return `SELECT ?film (MIN(?le) AS ?labelEn) (MIN(?lm) AS ?labelMul) (MIN(?de) AS ?description)
  (MIN(?date) AS ?firstDate) (MAX(?rev) AS ?revid) (MIN(?imdb) AS ?imdbId) (MIN(?tmdb) AS ?tmdbId)
  (GROUP_CONCAT(DISTINCT ?mpaLabel; separator="|") AS ?mpa) WHERE {
  VALUES ?film { ${values(qids)} }
  OPTIONAL { ?film rdfs:label ?le FILTER(LANG(?le) = "en") }
  OPTIONAL { ?film rdfs:label ?lm FILTER(LANG(?lm) = "mul") }
  OPTIONAL { ?film schema:description ?de FILTER(LANG(?de) = "en") }
  OPTIONAL { ?film wdt:P577 ?date }
  OPTIONAL { ?film schema:version ?rev }
  OPTIONAL { ?film wdt:P345 ?imdb }
  OPTIONAL { ?film wdt:P4947 ?tmdb }
  OPTIONAL { ?film wdt:P1657 ?mpaItem. ?mpaItem rdfs:label ?mpaLabel FILTER(LANG(?mpaLabel) = "en") }
} GROUP BY ?film`;
}

/**
 * Multi-valued facts as (film, kind, value, ord) rows: genres, directors, cast with their
 * ordinal, series (only items that are film series), and franchise.
 */
export function relationsQuery(qids: readonly string[]): string {
  return `SELECT ?film ?kind ?value ?ord WHERE {
  VALUES ?film { ${values(qids)} }
  {
    ?film wdt:P136 ?value. BIND("genre" AS ?kind)
  } UNION {
    ?film wdt:P57 ?value. BIND("director" AS ?kind)
  } UNION {
    ?film p:P161 ?st. ?st ps:P161 ?value. OPTIONAL { ?st pq:P1545 ?ord } BIND("cast" AS ?kind)
  } UNION {
    ?film wdt:P179 ?value. ?value wdt:P31/wdt:P279* wd:${WD.filmSeries}. BIND("series" AS ?kind)
  } UNION {
    ?film wdt:P8345 ?value. BIND("franchise" AS ?kind)
  }
}`;
}

/** Award wins (P166) and nominations (P1411) per film. */
export function awardsQuery(qids: readonly string[]): string {
  return `SELECT ?film ?kind (COUNT(?st) AS ?n) WHERE {
  VALUES ?film { ${values(qids)} }
  { ?film p:P166 ?st. BIND("wins" AS ?kind) } UNION { ?film p:P1411 ?st. BIND("noms" AS ?kind) }
} GROUP BY ?film ?kind`;
}

/** Review scores (P444) by Rotten Tomatoes or Metacritic (P447), with the date when present. */
export function reviewsQuery(qids: readonly string[]): string {
  return `SELECT ?film ?by ?score ?when WHERE {
  VALUES ?film { ${values(qids)} }
  VALUES ?by { wd:${WD.rottenTomatoes} wd:${WD.metacritic} }
  ?film p:P444 ?st. ?st ps:P444 ?score; pq:P447 ?by.
  OPTIONAL { ?st pq:P585 ?when }
}`;
}

/** English labels, falling back to the language-neutral "mul" label. */
export function labelsQuery(qids: readonly string[]): string {
  return `SELECT ?item (MIN(?le) AS ?labelEn) (MIN(?lm) AS ?labelMul) WHERE {
  VALUES ?item { ${values(qids)} }
  OPTIONAL { ?item rdfs:label ?le FILTER(LANG(?le) = "en") }
  OPTIONAL { ?item rdfs:label ?lm FILTER(LANG(?lm) = "mul") }
} GROUP BY ?item`;
}

/** Every genre item that is a root or a transitive subclass of one, with the root it reaches. */
export function genreClosureQuery(roots: readonly string[]): string {
  return `SELECT ?root ?genre WHERE {
  VALUES ?root { ${values(roots)} }
  ?genre wdt:P279* ?root.
}`;
}

// ---------- row parsers ----------

export interface PoolEntry {
  id: string;
  sitelinks: number;
  enwikiTitle: string;
  runtimeMin: number;
}

export function parsePool(rows: Row[]): PoolEntry[] {
  return rows.map((r) => ({
    id: r.film!,
    sitelinks: Number(r.sl),
    enwikiTitle: r.title!,
    runtimeMin: Math.round(Number(r.dur)),
  }));
}

/** Wikidata's precision of a date known to the month; a day is 11 and a year is 9. */
const MONTH_PRECISION = 10;

/** The release dates of one film. */
export interface ReleaseDates {
  /** The earliest date of any precision; a date known only to the year is its 1 January. */
  first: string;
  /** The dates known to the month or the day, earliest first. */
  precise: string[];
}

export function parseReleaseDates(rows: Row[]): Map<string, ReleaseDates> {
  const out = new Map<string, ReleaseDates>();
  for (const r of [...rows].sort((a, b) => a.date!.localeCompare(b.date!))) {
    const date = r.date!.slice(0, 10);
    const dates = out.get(r.film!) ?? { first: date, precise: [] };
    if (Number(r.precision) >= MONTH_PRECISION) dates.precise.push(date);
    out.set(r.film!, dates);
  }
  return out;
}

/** The earliest date of `year` that is known to the month or the day. */
export const preciseDateIn = (dates: ReleaseDates, year: string): string | undefined => dates.precise.find((d) => d.startsWith(`${year}-`));

export interface ReleasedFilm {
  id: string;
  enwikiTitle: string;
  /** The earliest release date; a date known only to the year gives way to a more precise one of that year. */
  releaseDate: string;
  runtimeMin: number | null;
  /** Has an English label, or the language-neutral "mul" one that stands in for it. */
  labelled: boolean;
}

export function parseReleased(rows: Row[]): ReleasedFilm[] {
  const facts = new Map(rows.map((r) => [r.film!, r]));
  return [...parseReleaseDates(rows)].map(([id, dates]) => {
    const r = facts.get(id)!;
    const releaseDate = yearOnly(dates.first) ? (preciseDateIn(dates, dates.first.slice(0, 4)) ?? dates.first) : dates.first;
    return { id, enwikiTitle: r.title!, releaseDate, runtimeMin: r.dur ? Math.round(Number(r.dur)) : null, labelled: Boolean(r.label) };
  });
}

/** One release date of a film with its qualifiers. */
export interface ReleaseDate {
  /** As exact as the statement: `2026-12-04`, `2026-12` or `2026`. */
  date: string;
  place: string | null;
  /** The ISO code of the place when it is a country. */
  iso: string | null;
  /** The item of its P437. */
  channel: string | null;
}

export interface ReleaseFacts {
  /** Typed as one of `RELEASE_CLASSES`; list articles and series are not. */
  isFilm: boolean;
  animated: boolean;
  label: string | null;
  genreQids: string[];
  runtimeMin: number | null;
  tmdbId: number | null;
  revision: number | null;
  dates: ReleaseDate[];
}

/** The length of an ISO date that a Wikidata precision stands for: year, month and day. */
const DATE_LENGTH: Readonly<Record<string, number>> = { 9: 4, [MONTH_PRECISION]: 7, 11: 10 };

export function parseReleaseFacts(rows: Row[]): Map<string, ReleaseFacts> {
  const byFilm = new Map<string, Row[]>();
  for (const r of rows) byFilm.set(r.film!, [...(byFilm.get(r.film!) ?? []), r]);
  return new Map(
    [...byFilm].map(([id, own]) => {
      const of = (kind: string) => own.flatMap((r) => (r.kind === kind && r.value ? [r.value] : [])).sort();
      const least = (kind: string) => {
        const found = of(kind).map(Number).filter((n) => Number.isFinite(n) && n > 0);
        return found.length > 0 ? Math.round(Math.min(...found)) : null;
      };
      const classes = of('class');
      const dates = own.flatMap((r) => {
        const length = r.kind === 'date' && DATE_LENGTH[r.precision!];
        return length ? [{ date: r.date!.slice(0, length), place: r.place ?? null, iso: r.iso ?? null, channel: r.channel ?? null }] : [];
      });
      const facts: ReleaseFacts = {
        isFilm: classes.some((c) => RELEASE_CLASSES.includes(c)),
        animated: classes.some((c) => ANIMATED_FILM_CLASSES.includes(c)),
        label: of('labelEn')[0] ?? of('labelMul')[0] ?? null,
        genreQids: of('genre').filter((q) => /^Q\d+$/.test(q)).sort(byQid),
        runtimeMin: least('runtime'),
        tmdbId: least('tmdb'),
        revision: least('revision'),
        // The server gives rows in any order; the stored list must not change with it.
        dates: dates.sort((a, b) => `${a.date} ${a.iso} ${a.place} ${a.channel}`.localeCompare(`${b.date} ${b.iso} ${b.place} ${b.channel}`)),
      };
      return [id, facts];
    }),
  );
}

export interface CoreFacts {
  id: string;
  title: string | null;
  description: string | null;
  releaseDate: string | null;
  year: number | null;
  mpaRating: string | null;
  imdbId: string | null;
  tmdbId: number | null;
  wdRevid: number | null;
}

/** MPA ratings from mildest to strictest; a film with several ratings keeps the strictest. */
const MPA_ORDER = ['G', 'PG', 'PG-13', 'R', 'NC-17'];

export function strictestMpa(labels: string): string | null {
  const known = labels.split('|').filter((l) => MPA_ORDER.includes(l));
  if (known.length === 0) return null;
  return known.reduce((a, b) => (MPA_ORDER.indexOf(b) > MPA_ORDER.indexOf(a) ? b : a));
}

export function parseCore(rows: Row[]): Map<string, CoreFacts> {
  const out = new Map<string, CoreFacts>();
  for (const r of rows) {
    const releaseDate = r.firstDate ? r.firstDate.slice(0, 10) : null;
    const tmdb = r.tmdbId ? Number(r.tmdbId) : NaN;
    out.set(r.film!, {
      id: r.film!,
      title: r.labelEn || r.labelMul || null,
      description: r.description || null,
      releaseDate,
      year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
      mpaRating: strictestMpa(r.mpa ?? ''),
      imdbId: r.imdbId || null,
      tmdbId: Number.isInteger(tmdb) ? tmdb : null,
      wdRevid: r.revid ? Number(r.revid) : null,
    });
  }
  return out;
}

export interface Relations {
  genreQids: string[];
  directorQids: string[];
  castQids: string[];
  seriesQid: string | null;
  franchiseQid: string | null;
}

export const MAX_CAST = 8;

const qidNum = (q: string) => Number(q.slice(1));
/** Orders QIDs by their numeric part. */
export const byQid = (a: string, b: string) => qidNum(a) - qidNum(b);

export function parseRelations(rows: Row[]): Map<string, Relations> {
  const acc = new Map<string, { genre: Set<string>; director: Set<string>; cast: Map<string, number>; series: Set<string>; franchise: Set<string> }>();
  for (const r of rows) {
    const id = r.film!;
    const value = r.value!;
    if (!/^Q\d+$/.test(value)) continue;
    let a = acc.get(id);
    if (!a) {
      a = { genre: new Set(), director: new Set(), cast: new Map(), series: new Set(), franchise: new Set() };
      acc.set(id, a);
    }
    switch (r.kind) {
      case 'genre':
      case 'director':
      case 'series':
      case 'franchise':
        a[r.kind].add(value);
        break;
      case 'cast': {
        const ord = Number(r.ord);
        const rank = Number.isFinite(ord) && r.ord ? ord : Number.MAX_SAFE_INTEGER;
        a.cast.set(value, Math.min(rank, a.cast.get(value) ?? Number.MAX_SAFE_INTEGER));
        break;
      }
    }
  }
  const out = new Map<string, Relations>();
  for (const [id, a] of acc) {
    const cast = [...a.cast].sort(([qa, ra], [qb, rb]) => ra - rb || byQid(qa, qb)).map(([q]) => q);
    out.set(id, {
      genreQids: [...a.genre].sort(byQid),
      directorQids: [...a.director].sort(byQid),
      castQids: cast.slice(0, MAX_CAST),
      seriesQid: [...a.series].filter((q) => !NOT_A_SERIES.includes(q)).sort(byQid)[0] ?? null,
      franchiseQid: [...a.franchise].sort(byQid)[0] ?? null,
    });
  }
  return out;
}

export function parseAwards(rows: Row[]): Map<string, { wins: number; noms: number }> {
  const out = new Map<string, { wins: number; noms: number }>();
  for (const r of rows) {
    const cur = out.get(r.film!) ?? { wins: 0, noms: 0 };
    if (r.kind === 'wins' || r.kind === 'noms') cur[r.kind] = Number(r.n);
    out.set(r.film!, cur);
  }
  return out;
}

/**
 * Normalises a review score to [0,1]: "93%" -> 0.93, "85/100" -> 0.85, "7.9/10" -> 0.79.
 * Returns null for anything else.
 */
export function normalizeScore(raw: string): number | null {
  const s = raw.trim();
  const pct = /^(\d+(?:\.\d+)?)\s*%$/.exec(s);
  if (pct) return clamp01(Number(pct[1]) / 100);
  const frac = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(s);
  if (frac && Number(frac[2]) > 0) return clamp01(Number(frac[1]) / Number(frac[2]));
  return null;
}

const clamp01 = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000;

/**
 * One score per reviewer. The headline formats win (a percentage for Rotten Tomatoes,
 * "/100" for Metacritic) over averages such as "7.9/10"; then the latest dated value; then the highest.
 */
export function parseReviews(rows: Row[]): Map<string, CriticScore[]> {
  const best = new Map<string, Map<CriticScore['source'], { rank: number; when: string; value: number }>>();
  for (const r of rows) {
    const value = normalizeScore(r.score ?? '');
    if (value === null) continue;
    const source = r.by === WD.rottenTomatoes ? 'rotten_tomatoes' : r.by === WD.metacritic ? 'metacritic' : null;
    if (!source) continue;
    const headline = source === 'rotten_tomatoes' ? /%$/.test(r.score!.trim()) : /\/\s*100$/.test(r.score!.trim());
    const cand = { rank: headline ? 1 : 0, when: r.when ?? '', value };
    const perFilm = best.get(r.film!) ?? new Map();
    const cur = perFilm.get(source);
    if (!cur || cand.rank > cur.rank || (cand.rank === cur.rank && (cand.when > cur.when || (cand.when === cur.when && cand.value > cur.value)))) {
      perFilm.set(source, cand);
    }
    best.set(r.film!, perFilm);
  }
  const out = new Map<string, CriticScore[]>();
  for (const [film, perFilm] of best) {
    out.set(
      film,
      (['rotten_tomatoes', 'metacritic'] as const).filter((s) => perFilm.has(s)).map((source) => ({ source, value: perFilm.get(source)!.value })),
    );
  }
  return out;
}

export function parseLabels(rows: Row[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    const label = r.labelEn || r.labelMul;
    if (label) out.set(r.item!, label);
  }
  return out;
}
