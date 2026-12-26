import { lt, lte } from 'drizzle-orm';
import { oldestWatch } from '../../data/tmdb/watch.ts';
import type { Db } from '../../db/client.ts';
import { tmdbDisplay, tmdbWatch } from '../../db/schema.ts';
import { freshAfter } from './rows.ts';
import { filmImageStore, pictureKey, type ImageStore } from './store.ts';

export interface SweepOptions {
  store?: Pick<ImageStore, 'sweep'>;
  now?: number;
}

/**
 * Deletes the TMDB rows past their limit (six months, and 30 days for the services), then every image file that no row names. It runs
 * at the start and after each change of the rows, also with the layer off, and never on a request.
 */
export async function sweepFilmImages(db: Db, { store = filmImageStore(), now = Date.now() }: SweepOptions = {}): Promise<{ rows: number; files: number }> {
  const old = await db.delete(tmdbDisplay).where(lte(tmdbDisplay.fetchedAt, freshAfter(now))).returning({ id: tmdbDisplay.filmId });
  const oldWatch = await db.delete(tmdbWatch).where(lt(tmdbWatch.fetchedAt, oldestWatch(now))).returning({ id: tmdbWatch.filmId });
  const rows = await db.select({ filmId: tmdbDisplay.filmId, poster: tmdbDisplay.posterPath, backdrop: tmdbDisplay.backdropPath }).from(tmdbDisplay);
  const wanted = new Set<string>();
  for (const { filmId, poster, backdrop } of rows) {
    if (poster) wanted.add(pictureKey(filmId, 'poster', poster));
    if (backdrop) wanted.add(pictureKey(filmId, 'backdrop', backdrop));
  }
  return { rows: old.length + oldWatch.length, files: await store.sweep(wanted) };
}

/** `sweepFilmImages` beside other work that must not fail with it: a failure is one line in the log. */
export async function trySweepFilmImages(db: Db, log: (line: string) => void = (line) => console.log(`[cinematch] ${line}`), opts: SweepOptions = {}): Promise<void> {
  try {
    const { rows, files } = await sweepFilmImages(db, opts);
    if (rows + files > 0) log(`film images: ${rows} old rows and ${files} files deleted`);
  } catch (err) {
    log(`film images: the clean-up failed (${err instanceof Error ? err.message : String(err)}); the next one tries again`);
  }
}
