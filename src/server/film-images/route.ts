import { and, eq, gt } from 'drizzle-orm';
import { TMDB_MAX_AGE_DAYS } from '../../data/tmdb/client.ts';
import { isImageKind, isSizeOf } from '../../data/tmdb/image-address.ts';
import type { Db } from '../../db/client.ts';
import { tmdbDisplay } from '../../db/schema.ts';
import { gated } from '../gate.ts';
import { getRuntime } from '../runtime.ts';
import { DAY_MS, filmImageStore, type ImageStore, type StoredImage } from './store.ts';

const FILM_ID = /^Q[1-9]\d{0,14}$/;
const BROWSER_MAX_AGE_S = DAY_MS / 1000;

export interface FilmImageDeps {
  /** Whether the image layer is on. It is off unless the caller says so. */
  on?: () => boolean | Promise<boolean>;
  db?: () => Promise<Db>;
  store?: () => Pick<ImageStore, 'image'>;
  now?: () => number;
}

type Params = Record<'filmId' | 'kind' | 'size', string>;

const GUARDS = {
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'",
};

/** An answer without an image. It never says which film, or why. */
const none = (status: number) => new Response(null, { status, headers: { ...GUARDS, 'cache-control': 'no-store' } });

const STATUS: Record<Extract<StoredImage, { failure: unknown }>['failure'], number> = { missing: 404, refused: 404, failed: 503, busy: 503 };

/**
 * `GET /api/v1/film-images/{filmId}/{kind}/{size}?v={tag}`: one film image, from the disk or once
 * from the image host. The request names a film and a fixed slot; the path comes from the film's
 * TMDB row, so no part of an outside address is ever read from it. The answer is the same for
 * everybody: no cookie and no profile is read, and a film's age rule does not apply, as in Search,
 * which shows every film to every profile.
 */
export function filmImageRoute({ on = () => false, db = async () => (await getRuntime()).db, store = filmImageStore, now = Date.now }: FilmImageDeps = {}) {
  async function answer(req: Request, params: Promise<Params>): Promise<Response> {
    if (!process.env.TMDB_API_TOKEN || !(await on())) return none(404);
    if (['cross-site', 'same-site'].includes(req.headers.get('sec-fetch-site') ?? '')) return none(403);
    const { filmId, kind, size } = await params;
    if (!FILM_ID.test(filmId) || !isImageKind(kind) || !isSizeOf(kind, size)) return none(400);

    const freshAfter = new Date(now() - TMDB_MAX_AGE_DAYS * DAY_MS);
    // Only the read counts as a request in flight: a slow image host must not hold up a restore.
    const rows = await gated(async () =>
      (await db())
        .select({ poster: tmdbDisplay.posterPath, backdrop: tmdbDisplay.backdropPath, fetchedAt: tmdbDisplay.fetchedAt })
        .from(tmdbDisplay)
        .where(and(eq(tmdbDisplay.filmId, filmId), gt(tmdbDisplay.fetchedAt, freshAfter))),
    );
    if (rows instanceof Response) return none(503);
    const row = rows[0];
    const path = row?.[kind];
    if (!row || !path) return none(404);

    const image = await store().image({ filmId, kind, size, path });
    if ('failure' in image) return none(STATUS[image.failure]);
    const rowLifeS = Math.floor((row.fetchedAt.getTime() - freshAfter.getTime()) / 1000);
    return new Response(image.bytes, {
      headers: { ...GUARDS, 'content-type': image.type, 'content-length': String(image.bytes.length), 'cache-control': `private, max-age=${Math.min(BROWSER_MAX_AGE_S, rowLifeS)}` },
    });
  }

  return (req: Request, { params }: { params: Promise<Params> }): Promise<Response> =>
    answer(req, params).catch((err: unknown) => {
      console.error('[cinematch]', err);
      return none(500);
    });
}
