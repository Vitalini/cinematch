import { eq } from 'drizzle-orm';
import { isImageKind, isSizeOf } from '../../data/tmdb/image-address.ts';
import type { Db } from '../../db/client.ts';
import { tmdbDisplay } from '../../db/schema.ts';
import { gated } from '../gate.ts';
import { lookupRule } from '../lookup-rule.ts';
import { getRuntime, type Runtime } from '../runtime.ts';
import { signedProfileId } from '../session.ts';
import { freshAfter, freshRows } from './rows.ts';
import { DAY_MS, filmImageStore, type ImageStore, type StoredImage } from './store.ts';

const FILM_ID = /^Q[1-9]\d{0,14}$/;
const BROWSER_MAX_AGE_S = DAY_MS / 1000;

export interface FilmImageDeps {
  /** Whether the image layer is on. It is off unless the caller says so. */
  on?: () => boolean | Promise<boolean>;
  runtime?: () => Promise<Pick<Runtime, 'db' | 'admitted' | 'cookieSecret'>>;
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
 * TMDB row, so no part of an outside address is ever read from it. A film that the age rule of the
 * lookups refuses to the profile of the request is answered like an unknown film. Without a profile
 * every film has its image. The route starts no profile and writes nothing.
 */
export function filmImageRoute({ on = () => false, runtime = getRuntime, db = async () => (await runtime()).db, store = filmImageStore, now = Date.now }: FilmImageDeps = {}) {
  async function answer(req: Request, params: Promise<Params>): Promise<Response> {
    if (!process.env.TMDB_API_TOKEN || !(await on())) return none(404);
    if (['cross-site', 'same-site'].includes(req.headers.get('sec-fetch-site') ?? '')) return none(403);
    const { filmId, kind, size } = await params;
    if (!FILM_ID.test(filmId) || !isImageKind(kind) || !isSizeOf(kind, size)) return none(400);

    const at = now();
    // Only the read counts as a request in flight: a slow image host must not hold up a restore.
    const rows = await gated(async () => {
      const { admitted, cookieSecret } = await runtime();
      const open = await db();
      const rule = await lookupRule({ db: open, admitted }, signedProfileId({ cookieSecret }, req));
      if (rule && !rule.only.has(filmId)) return [];
      return open
        .select({ poster: tmdbDisplay.posterPath, backdrop: tmdbDisplay.backdropPath, fetchedAt: tmdbDisplay.fetchedAt })
        .from(tmdbDisplay)
        .where(freshRows(at, eq(tmdbDisplay.filmId, filmId)));
    });
    if (rows instanceof Response) return none(503);
    const row = rows[0];
    const path = row?.[kind];
    if (!row || !path) return none(404);

    const image = await store().image({ filmId, kind, size, path });
    if ('failure' in image) return none(STATUS[image.failure]);
    const rowLifeS = Math.floor((row.fetchedAt.getTime() - freshAfter(at).getTime()) / 1000);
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
