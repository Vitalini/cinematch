import { and, gt, type SQL } from 'drizzle-orm';
import { TMDB_MAX_AGE_DAYS } from '../../data/tmdb/client.ts';
import { tmdbDisplay } from '../../db/schema.ts';
import { DAY_MS } from './store.ts';

/** The time a TMDB row must be younger than: the terms allow no use after six months. */
export const freshAfter = (now: number): Date => new Date(now - TMDB_MAX_AGE_DAYS * DAY_MS);

/** The rows of `tmdb_display` that may still be used, and that also match `where`. */
export const freshRows = (now: number, where?: SQL): SQL => and(gt(tmdbDisplay.fetchedAt, freshAfter(now)), where)!;
