/**
 * Fetches the plot section of every film's English Wikipedia article into the local cache.
 * The `text` step reads the cache only, so this can run while nothing else holds the database.
 *
 *   npm run plot:fetch                        # every film, most-linked first
 *   npm run plot:fetch -- --limit 300         # a sample, for the request rate
 *   npm run plot:fetch -- --budget-min 60     # stops after an hour; a rerun resumes from the cache
 */
import { cacheDir } from '../cache-root.ts';
import { parseArgs } from 'node:util';
import { desc, isNotNull } from 'drizzle-orm';
import { isMain, runCli } from '../../cli.ts';
import { openDb, type Db } from '../../db/client.ts';
import { film } from '../../db/schema.ts';
import { fmt, progress } from '../setup-state.ts';
import { createWikipediaClient, type WikipediaClient } from './client.ts';

export const STEP = 'plot';
export const PLOT_CACHE_DIR = cacheDir('wikipedia-plot');

export interface PlotResult {
  films: number;
  /** Films whose article has a plot section (fetched or cached). */
  withPlot: number;
  requests: number;
  /** Films left unfetched because the time budget ran out. */
  left: number;
  seconds: number;
}

/** Films with an English article, the most-linked first, so a time budget covers the best-known films. */
export async function plotTitles(db: Db, limit?: number): Promise<string[]> {
  const q = db.select({ title: film.enwikiTitle }).from(film).where(isNotNull(film.enwikiTitle)).orderBy(desc(film.sitelinks), film.id);
  const rows = limit ? await q.limit(limit) : await q;
  return rows.map((r) => r.title!);
}

/** Fetches serially through the client; stops early, between requests, once `budgetMs` has passed. */
export async function fetchPlots(titles: readonly string[], client: WikipediaClient, opts: { budgetMs?: number; log?: (l: string) => void } = {}): Promise<PlotResult> {
  const log = opts.log ?? (() => {});
  const started = Date.now();
  let withPlot = 0;
  let done = 0;
  for (const title of titles) {
    if (opts.budgetMs != null && Date.now() - started > opts.budgetMs) break;
    if ((await client.plot(title))?.plot) withPlot++;
    done++;
    if (done % 250 === 0) log(`${progress('plot', done, titles.length, started)}, ${client.stats.requests} requests, ${withPlot} with a plot`);
  }
  const seconds = (Date.now() - started) / 1000;
  return { films: done, withPlot, requests: client.stats.requests, left: titles.length - done, seconds };
}

export const plotClient = () => createWikipediaClient({ plotCacheDir: PLOT_CACHE_DIR });

/** `--limit` (films) and `--budget-min` (minutes) as positive numbers; anything else is an error, never "no limit". */
export function plotOptions(values: { limit?: string; 'budget-min'?: string }): { limit?: number; budgetMs?: number } {
  const positive = (raw: string | undefined, name: string, integer: boolean) => {
    if (raw == null) return undefined;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0 || (integer && !Number.isInteger(n))) throw new Error(`${name} takes a positive ${integer ? 'integer' : 'number'}`);
    return n;
  };
  const limit = positive(values.limit, '--limit', true);
  const minutes = positive(values['budget-min'], '--budget-min', false);
  return { limit, budgetMs: minutes != null ? minutes * 60_000 : undefined };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { limit: { type: 'string' }, 'budget-min': { type: 'string' } } });
  const { limit, budgetMs } = plotOptions(values);
  const { db, close } = await openDb();
  let titles: string[];
  try {
    titles = await plotTitles(db, limit);
  } finally {
    // The fetch runs without the database, so other scripts can use it meanwhile.
    await close();
  }
  const client = plotClient();
  const r = await fetchPlots(titles, client, { budgetMs, log: (l) => console.log(l) });
  const fresh = r.requests;
  console.log(
    `plot: ${r.films}/${titles.length} films in ${fmt(r.seconds)}, ${r.withPlot} with a plot section, ${fresh} requests (${(fresh / Math.max(r.seconds, 0.001)).toFixed(2)}/s), ${client.stats.cacheHits} cached, ${client.stats.rateLimited} rate-limited, ${r.left} left`,
  );
}

if (isMain(import.meta.url)) runCli(main);
