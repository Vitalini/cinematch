import { inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { excludedSet } from '../../db/upsert.ts';
import { film, genre, person, tvSeries } from '../../db/schema.ts';
import { fmt, progress, writeStep, type StepCounts } from '../setup-state.ts';
import { QueryTimeoutError, type Row, type WikidataClient } from './client.ts';
import { bucketsFor, primaryGenreFor, SERIES_GENRE_ROOTS, seriesRootsByBucket, tvRootsByBucket, type GenreBucket } from './genres.ts';
import { chunks, genreClosure, labelsFor, yearWindows } from './ingest.ts';
import { byQid, labelsQuery, MAX_CAST, parseLabels, WD } from './queries.ts';

export const SERIES_STEP = 'series';
/** The series step keeps one series for every this many films of the target. */
export const SERIES_PER_FILMS = 4;
export const FIRST_SERIES_YEAR = 1950;
/** Episode runtimes outside this range in minutes are data errors (a whole season, a total). */
export const MIN_EPISODE_RUNTIME = 5;
export const MAX_EPISODE_RUNTIME = 180;
const DETAIL_BATCH = 500;

/** The series classes the step selects, with their English labels, checked before it starts. */
export const SERIES_CLASSES: Record<string, string> = {
  Q5398426: 'television series',
  Q581714: 'animated series',
  // Most animated shows (The Simpsons, South Park) carry only this newer class.
  Q117467246: 'animated television series',
  Q63952888: 'anime television series',
  Q1259759: 'miniseries',
};
export const MINISERIES_CLASS = 'Q1259759';
export const ANIMATED_CLASSES: readonly string[] = ['Q581714', 'Q117467246', 'Q63952888'];

const values = (qids: readonly string[]) => qids.map((q) => `wd:${q}`).join(' ');
const dateTime = (year: number) => `"${year}-01-01T00:00:00Z"^^xsd:dateTime`;
const CLASS_VALUES = values(Object.keys(SERIES_CLASSES));

/** Series with a start (P580) or publication (P577) date in [fromYear, toYear) and an English Wikipedia article. */
export function seriesPoolQuery(fromYear: number, toYear: number): string {
  return `SELECT ?s ?sl ?title (MIN(?start) AS ?from) WHERE {
  VALUES ?cls { ${CLASS_VALUES} }
  ?s wdt:P31 ?cls.
  { ?s wdt:P580 ?start } UNION { ?s wdt:P577 ?start }
  FILTER(?start >= ${dateTime(fromYear)} && ?start < ${dateTime(toYear)})
  ?article schema:about ?s; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
  ?s wikibase:sitelinks ?sl.
} GROUP BY ?s ?sl ?title`;
}

/** Single-valued facts per series. Episode runtimes come only in minutes; every value is kept for the parser. */
export function seriesCoreQuery(qids: readonly string[]): string {
  return `SELECT ?s (MIN(?le) AS ?labelEn) (MIN(?lm) AS ?labelMul) (MIN(?de) AS ?description)
  (MIN(?st) AS ?start) (MIN(?pub) AS ?published) (MAX(?en) AS ?end) (MAX(?ns) AS ?seasons) (MAX(?ne) AS ?episodes)
  (GROUP_CONCAT(DISTINCT STR(?rt); separator="|") AS ?runtimes) (MAX(?rev) AS ?revid) (MIN(?imdb) AS ?imdbId)
  (GROUP_CONCAT(DISTINCT STRAFTER(STR(?cls), "entity/"); separator="|") AS ?classes) WHERE {
  VALUES ?s { ${values(qids)} }
  OPTIONAL { ?s rdfs:label ?le FILTER(LANG(?le) = "en") }
  OPTIONAL { ?s rdfs:label ?lm FILTER(LANG(?lm) = "mul") }
  OPTIONAL { ?s schema:description ?de FILTER(LANG(?de) = "en") }
  OPTIONAL { ?s wdt:P580 ?st }
  OPTIONAL { ?s wdt:P577 ?pub }
  OPTIONAL { ?s wdt:P582 ?en }
  OPTIONAL { ?s wdt:P2437 ?ns }
  OPTIONAL { ?s wdt:P1113 ?ne }
  OPTIONAL { ?s p:P2047/psv:P2047 [wikibase:quantityAmount ?rt; wikibase:quantityUnit wd:${WD.minute}] }
  OPTIONAL { ?s schema:version ?rev }
  OPTIONAL { ?s wdt:P345 ?imdb }
  OPTIONAL { VALUES ?cls { ${CLASS_VALUES} } ?s wdt:P31 ?cls }
} GROUP BY ?s`;
}

/** Genres, cast with their ordinal, and voice actors with their ordinal, as (series, kind, value, ord) rows. */
export function seriesRelationsQuery(qids: readonly string[]): string {
  return `SELECT ?s ?kind ?value ?ord WHERE {
  VALUES ?s { ${values(qids)} }
  {
    ?s wdt:P136 ?value. BIND("genre" AS ?kind)
  } UNION {
    ?s p:P161 ?st. ?st ps:P161 ?value. OPTIONAL { ?st pq:P1545 ?ord } BIND("cast" AS ?kind)
  } UNION {
    ?s p:P725 ?st. ?st ps:P725 ?value. OPTIONAL { ?st pq:P1545 ?ord } BIND("voice" AS ?kind)
  }
}`;
}

/**
 * Well-known items with a season count and an English article that are not typed with a series
 * class: the selection misses them. Only reported, as a check on the class list.
 */
export function untypedSeriesQuery(minSitelinks: number): string {
  return `SELECT ?s ?sl WHERE {
  ?s wdt:P2437 ?n; wikibase:sitelinks ?sl.
  FILTER(?sl >= ${minSitelinks})
  ?article schema:about ?s; schema:isPartOf <https://en.wikipedia.org/>.
  FILTER NOT EXISTS { VALUES ?cls { ${CLASS_VALUES} } ?s wdt:P31 ?cls }
} ORDER BY DESC(?sl) LIMIT 500`;
}

// ---------- row parsers ----------

export interface SeriesPoolEntry {
  id: string;
  sitelinks: number;
  enwikiTitle: string;
}

export function parseSeriesPool(rows: Row[]): SeriesPoolEntry[] {
  return rows.map((r) => ({ id: r.s!, sitelinks: Number(r.sl), enwikiTitle: r.title! }));
}

export interface SeriesCore {
  title: string | null;
  description: string | null;
  startYear: number | null;
  endYear: number | null;
  seasons: number | null;
  episodes: number | null;
  episodeRuntimeMin: number | null;
  classes: string[];
  imdbId: string | null;
  wdRevid: number | null;
}

const yearOf = (iso: string | undefined) => (iso && /^-?\d{4}/.test(iso) ? Number(iso.slice(0, 4)) : null);
const countOf = (raw: string | undefined, max: number) => {
  const n = Math.round(Number(raw));
  return raw && Number.isFinite(n) && n >= 1 && n <= max ? n : null;
};

/** The middle episode runtime in range (the lower one of two middles), or null when none is in range. */
export function episodeRuntime(raw: string | undefined): number | null {
  const mins = (raw ?? '')
    .split('|')
    .map(Number)
    .filter((m) => Number.isFinite(m) && m >= MIN_EPISODE_RUNTIME && m <= MAX_EPISODE_RUNTIME)
    .sort((a, b) => a - b);
  return mins.length > 0 ? Math.round(mins[Math.floor((mins.length - 1) / 2)]!) : null;
}

export function parseSeriesCore(rows: Row[]): Map<string, SeriesCore> {
  const out = new Map<string, SeriesCore>();
  for (const r of rows) {
    const starts = [yearOf(r.start), yearOf(r.published)].filter((y): y is number => y != null);
    const startYear = starts.length > 0 ? Math.min(...starts) : null;
    const endYear = yearOf(r.end);
    out.set(r.s!, {
      title: r.labelEn || r.labelMul || null,
      description: r.description || null,
      startYear,
      endYear: endYear != null && (startYear == null || endYear >= startYear) ? endYear : null,
      seasons: countOf(r.seasons, 1000),
      episodes: countOf(r.episodes, 100_000),
      episodeRuntimeMin: episodeRuntime(r.runtimes),
      classes: (r.classes ?? '').split('|').filter((c) => c in SERIES_CLASSES).sort(byQid),
      imdbId: r.imdbId || null,
      wdRevid: r.revid ? Number(r.revid) : null,
    });
  }
  return out;
}

export interface SeriesRelations {
  genreQids: string[];
  /** Billed cast (P161), or the voice actors (P725) when no cast is listed. */
  castQids: string[];
}

export function parseSeriesRelations(rows: Row[]): Map<string, SeriesRelations> {
  const acc = new Map<string, { genre: Set<string>; cast: Map<string, number>; voice: Map<string, number> }>();
  for (const r of rows) {
    if (!/^Q\d+$/.test(r.value ?? '')) continue;
    let a = acc.get(r.s!);
    if (!a) acc.set(r.s!, (a = { genre: new Set(), cast: new Map(), voice: new Map() }));
    if (r.kind === 'genre') a.genre.add(r.value!);
    else if (r.kind === 'cast' || r.kind === 'voice') {
      const ord = Number(r.ord);
      const rank = r.ord && Number.isFinite(ord) ? ord : Number.MAX_SAFE_INTEGER;
      const m = a[r.kind];
      m.set(r.value!, Math.min(rank, m.get(r.value!) ?? Number.MAX_SAFE_INTEGER));
    }
  }
  const ordered = (m: Map<string, number>) => [...m].sort(([qa, ra], [qb, rb]) => ra - rb || byQid(qa, qb)).map(([q]) => q).slice(0, MAX_CAST);
  const out = new Map<string, SeriesRelations>();
  for (const [id, a] of acc) {
    out.set(id, { genreQids: [...a.genre].sort(byQid), castQids: a.cast.size > 0 ? ordered(a.cast) : ordered(a.voice) });
  }
  return out;
}

/**
 * A season item typed as a series in Wikidata, known by its English article ("Twin Peaks season 3",
 * "Fargo (season 2)"). It is part of a show, not a show of its own.
 */
export const isSeasonArticle = (enwikiTitle: string | null | undefined): boolean => /\bseason \d+\)?$/i.test(enwikiTitle ?? '');

/**
 * The `count` best-known series by sitelinks (ties by QID), skipping QIDs already stored as films
 * and season items.
 */
export function selectSeries(pool: Iterable<SeriesPoolEntry>, filmIds: ReadonlySet<string>, count: number): SeriesPoolEntry[] {
  return [...pool]
    .filter((e) => !filmIds.has(e.id) && !isSeasonArticle(e.enwikiTitle))
    .sort((a, b) => b.sitelinks - a.sitelinks || byQid(a.id, b.id))
    .slice(0, count);
}

// ---------- the step ----------

export interface SeriesOptions {
  /** The film target; the step keeps `round(target / SERIES_PER_FILMS)` series. */
  target: number;
  fromYear?: number;
  toYear?: number;
  windowYears?: number;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface SeriesResult {
  series: number;
  pool: number;
  counts: StepCounts;
}

type SeriesRow = typeof tvSeries.$inferInsert;

/**
 * Builds the series catalog from WDQS. It writes `tv_series`, adds missing `person` and `genre`
 * rows and never changes or deletes an existing row of any other table, so film data stays as it is.
 */
export async function ingestSeries(db: Db, client: WikidataClient, opts: SeriesOptions): Promise<SeriesResult> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const fromYear = opts.fromYear ?? FIRST_SERIES_YEAR;
  const toYear = opts.toYear ?? now().getUTCFullYear() + 1;
  const want = Math.max(1, Math.round(opts.target / SERIES_PER_FILMS));
  const catalogVersion = `wd-${now().toISOString().slice(0, 10)}`;
  const started = Date.now();
  await writeStep(db, SERIES_STEP, 'running', { counts: { target: opts.target } });
  await checkLabels(client);

  const pool = new Map<string, SeriesPoolEntry>();
  const windows = yearWindows(fromYear, toYear, opts.windowYears ?? 10);
  for (const [i, [from, to]] of windows.entries()) {
    for (const e of await poolWindow(client, from, to, log)) {
      const prev = pool.get(e.id);
      if (!prev || e.sitelinks > prev.sitelinks) pool.set(e.id, e);
    }
    log(progress('series pool windows', i + 1, windows.length, started) + `, ${pool.size} series so far`);
  }
  const filmIds = new Set((await db.select({ id: film.id }).from(film)).map((r) => r.id));
  const selected = selectSeries(pool.values(), filmIds, want);
  const poolSeconds = (Date.now() - started) / 1000;
  log(`series pool: ${pool.size} series in ${fmt(poolSeconds)}, keeping ${selected.length}`);

  const closure = await genreClosure(client, seriesRootsByBucket());
  const tvClosure = await genreClosure(client, tvRootsByBucket());
  const detailStart = Date.now();
  const rows: SeriesRow[] = [];
  for (const batch of chunks(selected, DETAIL_BATCH)) {
    const qids = batch.map((e) => e.id);
    const core = parseSeriesCore(await client.query(seriesCoreQuery(qids)));
    const relations = parseSeriesRelations(await client.query(seriesRelationsQuery(qids)));
    const part = batch.flatMap((e) => {
      const c = core.get(e.id);
      return c ? [seriesRow(e, c, relations.get(e.id), closure, tvClosure, now(), catalogVersion)] : [];
    });
    await upsertSeries(db, part);
    rows.push(...part);
    log(progress('series details', rows.length, selected.length, detailStart));
  }

  const pruned = await pruneSeasonItems(db);
  const people = await addPeople(db, client, rows);
  const genres = await addGenres(db, client, rows, closure);
  const minSitelinks = selected.at(-1)?.sitelinks ?? 0;
  const untyped = (await client.query(untypedSeriesQuery(Math.max(minSitelinks, 1)))).length;

  const has = (f: (r: SeriesRow) => boolean) => rows.filter(f).length;
  const counts: StepCounts = {
    target: opts.target,
    series: rows.length,
    pool: pool.size,
    with_start_year: has((r) => r.startYear != null),
    with_end_year: has((r) => r.endYear != null),
    with_seasons: has((r) => r.seasons != null),
    with_episodes: has((r) => r.episodes != null),
    with_episode_runtime: has((r) => r.episodeRuntimeMin != null),
    with_cast: has((r) => (r.castQids?.length ?? 0) > 0),
    with_genre_bucket: has((r) => (r.genreBuckets?.length ?? 0) > 0),
    miniseries: has((r) => r.classes?.includes(MINISERIES_CLASS) ?? false),
    animated: has((r) => r.classes?.some((c) => ANIMATED_CLASSES.includes(c)) ?? false),
    season_items_removed: pruned.length,
    new_people: people,
    new_genres: genres,
    untyped_above_min_sitelinks: untyped,
    min_sitelinks: minSitelinks,
    pool_seconds: Math.round(poolSeconds),
    detail_seconds: Math.round((Date.now() - detailStart) / 1000),
    catalog_version: catalogVersion,
  };
  await writeStep(db, SERIES_STEP, 'done', { counts });
  return { series: rows.length, pool: pool.size, counts };
}

function seriesRow(
  e: SeriesPoolEntry,
  c: SeriesCore,
  rel: SeriesRelations | undefined,
  closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>,
  tvClosure: ReadonlyMap<string, ReadonlySet<GenreBucket>>,
  fetchedAt: Date,
  catalogVersion: string,
): SeriesRow {
  const genreQids = rel?.genreQids ?? [];
  const animated = c.classes.some((k) => ANIMATED_CLASSES.includes(k));
  const buckets = bucketsFor(genreQids, closure);
  if (animated && !buckets.includes('animation')) buckets.unshift('animation');
  return {
    id: e.id,
    title: c.title ?? e.enwikiTitle,
    description: c.description,
    enwikiTitle: e.enwikiTitle,
    startYear: c.startYear,
    endYear: c.endYear,
    genreQids,
    genreBuckets: buckets,
    // TV genres decide first: a "neo-Western" tag should not outvote "crime television series".
    primaryGenre: animated ? 'animation' : (primaryGenreFor(genreQids, tvClosure) ?? primaryGenreFor(genreQids, closure)),
    castQids: rel?.castQids ?? [],
    seasons: c.seasons,
    episodes: c.episodes,
    episodeRuntimeMin: c.episodeRuntimeMin,
    classes: c.classes,
    sitelinks: e.sitelinks,
    imdbId: c.imdbId,
    wdRevid: c.wdRevid,
    fetchedAt,
    catalogVersion,
  };
}

async function poolWindow(client: WikidataClient, from: number, to: number, log: (l: string) => void): Promise<SeriesPoolEntry[]> {
  try {
    return parseSeriesPool(await client.query(seriesPoolQuery(from, to)));
  } catch (err) {
    if (!(err instanceof QueryTimeoutError) || to - from <= 1) throw err;
    const mid = from + Math.floor((to - from) / 2);
    log(`series pool: ${from}-${to - 1} timed out, splitting at ${mid}`);
    return [...(await poolWindow(client, from, mid, log)), ...(await poolWindow(client, mid, to, log))];
  }
}

/** Fails when a series class or a TV genre root no longer carries the label the step relies on. */
async function checkLabels(client: WikidataClient): Promise<void> {
  const expected: Record<string, string> = { ...SERIES_CLASSES, ...Object.assign({}, ...Object.values(SERIES_GENRE_ROOTS)) };
  const labels = parseLabels(await client.query(labelsQuery(Object.keys(expected))));
  for (const [qid, label] of Object.entries(expected)) {
    if (labels.get(qid) !== label) throw new Error(`Series item ${qid} is labelled "${labels.get(qid) ?? ''}", expected "${label}"`);
  }
}

/**
 * Deletes stored season items (see `isSeasonArticle`) from a catalog built before the step skipped
 * them, with any watch marks on them. Returns the deleted ids. No network.
 */
export async function pruneSeasonItems(db: Db): Promise<string[]> {
  const rows = await db.select({ id: tvSeries.id, enwikiTitle: tvSeries.enwikiTitle }).from(tvSeries);
  const ids = rows.filter((r) => isSeasonArticle(r.enwikiTitle)).map((r) => r.id);
  if (ids.length > 0) await db.delete(tvSeries).where(inArray(tvSeries.id, ids));
  return ids;
}

async function upsertSeries(db: Db, rows: SeriesRow[]): Promise<void> {
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]!).filter((k) => k !== 'id') as Array<keyof SeriesRow & string>;
  await db.insert(tvSeries).values(rows).onConflictDoUpdate({ target: tvSeries.id, set: excludedSet(tvSeries, cols) });
}

/** Ids from `ids` that have no row in `table` yet. */
async function missingIds(db: Db, table: typeof person | typeof genre, ids: string[]): Promise<string[]> {
  const have = new Set<string>();
  for (const part of chunks(ids)) {
    for (const r of await db.select({ id: table.id }).from(table).where(inArray(table.id, part))) have.add(r.id);
  }
  return ids.filter((id) => !have.has(id));
}

/** Names for cast members not stored yet. Existing people keep their stored name. */
async function addPeople(db: Db, client: WikidataClient, rows: SeriesRow[]): Promise<number> {
  const ids = await missingIds(db, person, [...new Set(rows.flatMap((r) => r.castQids ?? []))].sort(byQid));
  const labels = await labelsFor(client, ids);
  const values = [...labels].map(([id, name]) => ({ id, name }));
  for (const part of chunks(values)) await db.insert(person).values(part).onConflictDoNothing();
  return values.length;
}

/** Labels and buckets for TV genres not stored yet. Existing genres keep their stored bucket. */
async function addGenres(db: Db, client: WikidataClient, rows: SeriesRow[], closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>): Promise<number> {
  const ids = await missingIds(db, genre, [...new Set(rows.flatMap((r) => r.genreQids ?? []))].sort(byQid));
  const labels = await labelsFor(client, ids);
  const values = ids.filter((id) => labels.has(id)).map((id) => ({ id, label: labels.get(id)!, bucket: bucketsFor([id], closure)[0] ?? 'other' }));
  for (const part of chunks(values)) await db.insert(genre).values(part).onConflictDoNothing();
  return values.length;
}
