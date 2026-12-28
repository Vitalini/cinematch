import { existsSync } from 'node:fs';
import { isNotNull, or } from 'drizzle-orm';
import { TMDB_LOGO } from '../../data/tmdb/logo.ts';
import type { Db } from '../../db/client.ts';
import { tmdbDisplay } from '../../db/schema.ts';
import { freshRows } from './rows.ts';

/** Whether anything from TMDB may show: a token is set, and `TMDB_DISPLAY` is not `off`. */
export const tmdbDisplayOn = (): boolean => Boolean(process.env.TMDB_API_TOKEN) && process.env.TMDB_DISPLAY !== 'off';

/** Whether the file of the TMDB logo is in place. The repository does not hold it. */
export const tmdbLogoInPlace = (): boolean => existsSync(/*turbopackIgnore: true*/ TMDB_LOGO);

/** Whether film images may show: TMDB may, `FILM_IMAGES` is not `off`, and the logo for the credit is in place. */
export const filmImagesOn = (): boolean => tmdbDisplayOn() && process.env.FILM_IMAGES !== 'off' && tmdbLogoInPlace();

/** True when film images are on and at least one film has one, so a page needs their credit. Reads nothing while they are off. */
export async function filmImagesShown(db: Db): Promise<boolean> {
  if (!filmImagesOn()) return false;
  const some = await db
    .select({ filmId: tmdbDisplay.filmId })
    .from(tmdbDisplay)
    .where(freshRows(Date.now(), or(isNotNull(tmdbDisplay.posterPath), isNotNull(tmdbDisplay.backdropPath))))
    .limit(1);
  return some.length > 0;
}
