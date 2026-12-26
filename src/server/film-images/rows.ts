import { and, gt, lt, lte, type SQL } from 'drizzle-orm';
import { TMDB_MAX_AGE_DAYS } from '../../data/tmdb/client.ts';
import { oldestWatch } from '../../data/tmdb/watch.ts';
import type { Db } from '../../db/client.ts';
import { tmdbDisplay, tmdbWatch } from '../../db/schema.ts';
import { DAY_MS } from './store.ts';

/** The time a TMDB row must be younger than: the terms allow no use after six months. */
export const freshAfter = (now: number): Date => new Date(now - TMDB_MAX_AGE_DAYS * DAY_MS);

/** The rows of `tmdb_display` that may still be used, and that also match `where`. */
export const freshRows = (now: number, where?: SQL): SQL => and(gt(tmdbDisplay.fetchedAt, freshAfter(now)), where)!;

/** Deletes the TMDB rows past their limit (six months, and 30 days for the services), and gives their number. */
export async function deleteOldRows(db: Pick<Db, 'delete'>, now = Date.now()): Promise<number> {
  const old = await db.delete(tmdbDisplay).where(lte(tmdbDisplay.fetchedAt, freshAfter(now))).returning({ id: tmdbDisplay.filmId });
  const oldWatch = await db.delete(tmdbWatch).where(lt(tmdbWatch.fetchedAt, oldestWatch(now))).returning({ id: tmdbWatch.filmId });
  return old.length + oldWatch.length;
}
