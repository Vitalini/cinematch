/**
 * Display-only enrichment: the rating, the image paths and the services of every film with a TMDB id.
 *
 *   npm run tmdb:enrich                    # network: about 20 films a second at most
 *   npm run tmdb:enrich -- --limit 100     # the 100 best-known films that need it
 *
 * While a server holds the data folder, the command runs as an admin job there and prints its log.
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { isMain, runCli } from '../../cli.ts';
import { loadEnv } from '../../config/env.ts';
import { DEFAULT_DATABASE_URL, openDb, type Db } from '../../db/client.ts';
import { tmdbDisplay, tmdbWatch } from '../../db/schema.ts';
import { excludedSet } from '../../db/upsert.ts';
import { trySweepFilmImages } from '../../server/film-images/sweep.ts';
import { fixtureFetchFromEnv } from '../fixture-fetch.ts';
import { runOnLiveServer, type CommandIo } from '../server-job.ts';
import { createTmdbClient, TMDB_MAX_AGE_DAYS, TMDB_REFRESH_DAYS, type TmdbClient } from './client.ts';
import { TMDB_LOGO } from './logo.ts';
import { WATCH_MAX_AGE_DAYS, WATCH_REFRESH_DAYS } from './watch.ts';

export interface EnrichResult {
  fetched: number;
  stored: number;
  unknown: number;
  dropped: number;
}

export interface EnrichOptions {
  limit?: number;
  /** The clock. A row carries the time of its own answer: a run takes minutes and can pass midnight. */
  now?: () => Date;
  log?: (line: string) => void;
  /** Runs after each film; a throw stops the run there, and the next run goes on from that film. */
  afterFilm?: (done: number, total: number) => Promise<void>;
}

/**
 * Drops the rows past their limit (six months, and 30 days for the services) and the rows whose
 * film lost or changed its TMDB id (P4947). Then asks once for every film with a missing or an old
 * row, or with a row from before the backdrops: the better-known films first. One request fills
 * both tables. A row is written over in place, so its rating stays visible during the run. An id
 * TMDB does not know has no row; a film without any service has a row that says so. At the end the
 * image files that no row names any more are deleted.
 */
export async function enrichTmdb(db: Db, client: TmdbClient, opts: EnrichOptions = {}): Promise<EnrichResult> {
  const { now = () => new Date(), log = () => {}, afterFilm = async () => {} } = opts;
  const start = now().getTime();
  const daysAgo = (days: number) => new Date(start - days * 86_400_000).toISOString();
  const dropped = await db.execute<{ film_id: string }>(sql`
    delete from tmdb_display d using film f
    where f.id = d.film_id and (d.fetched_at < ${daysAgo(TMDB_MAX_AGE_DAYS)} or f.tmdb_id is distinct from d.tmdb_id)
    returning d.film_id`);
  const droppedWatch = await db.execute<{ film_id: string }>(sql`
    delete from tmdb_watch w using film f
    where f.id = w.film_id and (w.fetched_at < ${daysAgo(WATCH_MAX_AGE_DAYS)} or f.tmdb_id is distinct from w.tmdb_id)
    returning w.film_id`);

  const todo = await db.execute<{ id: string; tmdb_id: number }>(sql`
    select f.id, f.tmdb_id from film f
    where f.tmdb_id is not null and not (
      exists (select 1 from tmdb_display d where d.film_id = f.id and d.backdrop_asked and d.fetched_at >= ${daysAgo(TMDB_REFRESH_DAYS)})
      and exists (select 1 from tmdb_watch w where w.film_id = f.id and w.fetched_at >= ${daysAgo(WATCH_REFRESH_DAYS)}))
    order by f.pop_pct desc nulls last, f.sitelinks desc, substring(f.id from 2)::bigint
    limit ${opts.limit ?? 1_000_000}`);

  const result: EnrichResult = { fetched: 0, stored: 0, unknown: 0, dropped: dropped.rows.length + droppedWatch.rows.length };
  for (const { id: filmId, tmdb_id: tmdbId } of todo.rows) {
    const movie = await client.movie(tmdbId);
    const fetchedAt = now();
    result.fetched++;
    if (movie) {
      const { watch, ...display } = movie;
      await db
        .insert(tmdbDisplay)
        .values({ filmId, tmdbId, ...display, backdropAsked: true, fetchedAt })
        .onConflictDoUpdate({ target: tmdbDisplay.filmId, set: excludedSet(tmdbDisplay, ['tmdbId', 'posterPath', 'backdropPath', 'backdropAsked', 'voteAverage', 'voteCount', 'fetchedAt']) });
      if (watch) {
        await db
          .insert(tmdbWatch)
          .values({ filmId, tmdbId, regions: watch, fetchedAt })
          .onConflictDoUpdate({ target: tmdbWatch.filmId, set: excludedSet(tmdbWatch, ['tmdbId', 'regions', 'fetchedAt']) });
      }
      result.stored++;
    } else {
      await db.delete(tmdbDisplay).where(eq(tmdbDisplay.filmId, filmId));
      await db.delete(tmdbWatch).where(eq(tmdbWatch.filmId, filmId));
      result.unknown++;
    }
    if (result.fetched % 500 === 0) log(`tmdb: ${result.fetched}/${todo.rows.length} fetched`);
    await afterFilm(result.fetched, todo.rows.length);
  }
  await trySweepFilmImages(db, log, { now: now().getTime() });
  log(`tmdb: ${result.stored} films stored, ${result.unknown} ids unknown to TMDB, ${result.dropped} old rows dropped, ${client.stats.requests} requests`);
  return result;
}

/** Why the enrichment cannot run, or null when it can. */
export function skipReason(env: { TMDB_API_TOKEN?: string; TMDB_DISPLAY?: string }, logo = TMDB_LOGO): string | null {
  if (!env.TMDB_API_TOKEN) return 'TMDB_API_TOKEN not set';
  if (env.TMDB_DISPLAY === 'off') return 'TMDB_DISPLAY is off';
  if (!existsSync(logo)) return 'public/tmdb-logo.svg missing: save an approved logo from https://www.themoviedb.org/about/logos-attribution first';
  return null;
}

export async function enrichCommand(args: string[], io: CommandIo & { fetch?: typeof fetch; logo?: string } = {}): Promise<void> {
  const { values } = parseArgs({ args, options: { dir: { type: 'string' }, limit: { type: 'string' } } });
  const limit = z.coerce.number().int().min(1).optional().safeParse(values.limit);
  if (!limit.success) throw new Error('--limit takes a whole number from 1');
  const log = io.log ?? console.log;
  const env = loadEnv();
  const url = values.dir ? `pglite:${values.dir}` : env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  // The token and the logo of the server count there, not those of this shell.
  if (await runOnLiveServer(url, 'tmdb-enrich', { limit: limit.data }, io)) return;
  const skip = skipReason(env, io.logo);
  if (skip) return log(`SKIP: ${skip}`);
  const { db, close } = await openDb(url);
  try {
    await enrichTmdb(db, createTmdbClient({ token: env.TMDB_API_TOKEN!, fetch: io.fetch, sleep: io.sleep }), { limit: limit.data, log });
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(() => enrichCommand(process.argv.slice(2), { fetch: fixtureFetchFromEnv() }));
