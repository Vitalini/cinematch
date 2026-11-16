import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../../cli.ts';
import { loadEnv } from '../../config/env.ts';
import { openDb, urlFromArgs, type Db } from '../../db/client.ts';
import { tmdbDisplay } from '../../db/schema.ts';
import { excludedSet } from '../../db/upsert.ts';
import { fromRoot } from '../../paths.ts';
import { createTmdbClient, TMDB_REFRESH_DAYS, type TmdbClient } from './client.ts';

/** The approved TMDB logo. It must be in place before any TMDB data is stored. */
export const TMDB_LOGO = fromRoot('public', 'tmdb-logo.svg');

export interface EnrichResult {
  fetched: number;
  stored: number;
  unknown: number;
  dropped: number;
}

/**
 * Display-only enrichment. Drops rows older than `TMDB_REFRESH_DAYS` and rows whose film lost
 * or changed its TMDB id (P4947), then fetches every film with a TMDB id and no row: the
 * better-known films first. Ids TMDB does not know get no row.
 */
export async function enrichTmdb(
  db: Db,
  client: TmdbClient,
  opts: { limit?: number; now?: Date; log?: (line: string) => void } = {},
): Promise<EnrichResult> {
  const now = opts.now ?? new Date();
  const log = opts.log ?? (() => {});
  const cutoff = new Date(now.getTime() - TMDB_REFRESH_DAYS * 86_400_000);
  const dropped = await db.execute<{ film_id: string }>(sql`
    delete from tmdb_display d using film f
    where f.id = d.film_id and (d.fetched_at < ${cutoff.toISOString()} or f.tmdb_id is distinct from d.tmdb_id)
    returning d.film_id`);

  const todo = await db.execute<{ id: string; tmdb_id: number }>(sql`
    select f.id, f.tmdb_id from film f
    where f.tmdb_id is not null and not exists (select 1 from tmdb_display d where d.film_id = f.id)
    order by f.pop_pct desc nulls last, f.sitelinks desc, substring(f.id from 2)::bigint
    limit ${opts.limit ?? 1_000_000}`);

  const result: EnrichResult = { fetched: 0, stored: 0, unknown: 0, dropped: dropped.rows.length };
  for (const row of todo.rows) {
    const movie = await client.movie(row.tmdb_id);
    result.fetched++;
    if (!movie) {
      result.unknown++;
      continue;
    }
    const values = { filmId: row.id, tmdbId: row.tmdb_id, posterPath: movie.posterPath, voteAverage: movie.voteAverage, voteCount: movie.voteCount, fetchedAt: now };
    await db
      .insert(tmdbDisplay)
      .values(values)
      .onConflictDoUpdate({ target: tmdbDisplay.filmId, set: excludedSet(tmdbDisplay, ['tmdbId', 'posterPath', 'voteAverage', 'voteCount', 'fetchedAt']) });
    result.stored++;
    if (result.fetched % 500 === 0) log(`tmdb: ${result.fetched}/${todo.rows.length} fetched`);
  }
  return result;
}

/** Why the enrichment cannot run, or null when it can. */
export function skipReason(env: { TMDB_API_TOKEN?: string }, logo = TMDB_LOGO): string | null {
  if (!env.TMDB_API_TOKEN) return 'TMDB_API_TOKEN not set';
  if (!existsSync(logo)) return 'public/tmdb-logo.svg missing: save an approved logo from https://www.themoviedb.org/about/logos-attribution first';
  return null;
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const env = loadEnv();
    const skip = skipReason(env);
    if (skip) {
      console.log(`SKIP: ${skip}`);
      return;
    }
    const { values } = parseArgs({ options: { dir: { type: 'string' }, limit: { type: 'string' } } });
    const { db, close } = await openDb(urlFromArgs(process.argv));
    try {
      const client = createTmdbClient({ token: env.TMDB_API_TOKEN! });
      const r = await enrichTmdb(db, client, { limit: values.limit ? Number(values.limit) : undefined, log: console.log });
      console.log(`tmdb: ${r.stored} rows stored, ${r.unknown} ids unknown to TMDB, ${r.dropped} old rows dropped, ${client.stats.requests} requests`);
    } finally {
      await close();
    }
  });
}
