import type { film } from '../../db/schema.ts';
import { fetchAltKeys } from './alt-titles.ts';
import type { WikidataClient } from './client.ts';
import { seriesRootsByBucket, tvRootsByBucket, type GenreBucket } from './genres.ts';
import { detailRows, genreClosure } from './ingest.ts';
import { entryQuery, FILM_CLASSES, parsePool } from './queries.ts';
import { SERIES_CLASSES } from './series-classes.ts';
import { isSeasonArticle, parseSeriesCore, parseSeriesRelations, seriesCoreQuery, seriesRelationsQuery, seriesRow, type SeriesRow } from './series.ts';

/** "television series season": the class of a season item, which the series step never keeps. */
export const SEASON_CLASS = 'Q3464665';

export type FilmRow = typeof film.$inferInsert;
export type TitleClass = 'film' | 'series' | 'season' | 'other';

const values = (qids: readonly string[]) => qids.map((q) => `wd:${q}`).join(' ');

/** The classes (P31) of given items with their English labels. */
export function kindQuery(qids: readonly string[]): string {
  return `SELECT ?item ?class ?classLabel WHERE {
  VALUES ?item { ${values(qids)} }
  ?item wdt:P31 ?class.
  OPTIONAL { ?class rdfs:label ?classLabel. FILTER(LANG(?classLabel) = "en") }
}`;
}

/** Film when the item is a film, an animated film or an anime film; series for a series class; a season first, by class or by its article title. */
export function classify(classes: readonly string[], enwikiTitle: string | null): TitleClass {
  if (classes.includes(SEASON_CLASS) || isSeasonArticle(enwikiTitle)) return 'season';
  if (classes.some((c) => FILM_CLASSES.includes(c))) return 'film';
  if (classes.some((c) => c in SERIES_CLASSES)) return 'series';
  return 'other';
}

export interface FetchedTitle {
  id: string;
  kind: TitleClass;
  /** English labels of the item's classes, for a refusal that names them. */
  classLabels: string[];
  enwikiTitle: string | null;
  sitelinks: number;
  /** The row `ingest` would store; set for a film with an English article. */
  film: FilmRow | null;
  /** The row the series step would store; set for a series with an English article. */
  series: SeriesRow | null;
  /** The genre closure the row's buckets came from, for labelling new genres. */
  closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>;
}

/**
 * Fetches one item the way the batch steps do. `facts` should have its cache off, so the answer
 * is current; `cached` serves the genre closures, which change rarely.
 */
export async function fetchTitle(facts: WikidataClient, cached: WikidataClient, qid: string, now: Date): Promise<FetchedTitle> {
  const classRows = await facts.query(kindQuery([qid]));
  const classes = [...new Set(classRows.map((r) => r.class!))];
  const classLabels = [...new Set(classRows.map((r) => r.classLabel ?? r.class!))];
  const entry = parsePool(await facts.query(entryQuery([qid])))[0] ?? null;
  const out: FetchedTitle = { id: qid, kind: classify(classes, entry?.enwikiTitle ?? null), classLabels, enwikiTitle: entry?.enwikiTitle ?? null, sitelinks: entry?.sitelinks ?? 0, film: null, series: null, closure: new Map() };
  if (!entry) return out;
  const catalogVersion = `wd-${now.toISOString().slice(0, 10)}`;

  if (out.kind === 'film') {
    out.closure = await genreClosure(cached);
    const [row] = await detailRows(facts, [entry], out.closure, now, catalogVersion);
    if (row) {
      const altKeys = (await fetchAltKeys(facts, [{ id: qid, title: row.title }])).get(qid)!;
      out.film = { ...row, runtimeMin: Number.isFinite(entry.runtimeMin) ? entry.runtimeMin : null, altKeys };
    }
  } else if (out.kind === 'series') {
    const core = parseSeriesCore(await facts.query(seriesCoreQuery([qid]))).get(qid);
    const rel = parseSeriesRelations(await facts.query(seriesRelationsQuery([qid]))).get(qid);
    out.closure = await genreClosure(cached, seriesRootsByBucket());
    if (core) out.series = seriesRow(entry, core, rel, out.closure, await genreClosure(cached, tvRootsByBucket()), now, catalogVersion);
  }
  return out;
}
