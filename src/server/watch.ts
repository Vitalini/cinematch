import { and, eq, gte, max, sql } from 'drizzle-orm';
import { oldestWatch, WATCH_MAX_AGE_DAYS, WATCH_REGIONS, type WatchOffers } from '../data/tmdb/watch.ts';
import type { Db } from '../db/client.ts';
import { film, titleOverride, tmdbWatch } from '../db/schema.ts';
import { tmdbDisplayOn } from './film-images/layer.ts';
import { DAY_MS } from './film-images/store.ts';
import { gated } from './gate.ts';
import { lookupRule } from './lookup-rule.ts';
import { getRuntime, type Runtime } from './runtime.ts';
import { signedProfileId } from './session.ts';

const FILM_ID = /^Q[1-9]\d{0,14}$/;

/** Whether the app may show where to watch a film. A page asks this first and sends no request while it is off. */
export const watchOn = tmdbDisplayOn;

/** Where to watch one film in one region. With three empty lists, no service is known there. */
export interface FilmWatch extends WatchOffers {
  region: string;
  /** The page of the film at TMDB, for the credit. It does not name the region, so a click tells TMDB none. */
  link: string;
  /** The day of the data, UTC: `YYYY-MM-DD`. */
  checked: string;
}

/** The body of a 200. `watch` is null when nothing is known: never fetched, or too old to show. */
export interface WatchAnswer {
  watch: FilmWatch | null;
}

const dayOf = (at: number | Date): string => new Date(at).toISOString().slice(0, 10);

/** Joins the watch data of a film that may show now. */
const mayShow = (now: number) => and(eq(tmdbWatch.filmId, film.id), eq(tmdbWatch.tmdbId, film.tmdbId), gte(tmdbWatch.fetchedAt, oldestWatch(now)));
const ownOverride = and(eq(titleOverride.kind, 'film'), eq(titleOverride.titleId, film.id));
const notHidden = sql`not coalesce(${titleOverride.hidden}, false)`;

/** The watch data of a film that a screen may show, or undefined when the catalogue has no such film or hides it. */
async function readWatch(db: Db, filmId: string, region: string, now: number): Promise<FilmWatch | null | undefined> {
  const [row] = await db
    .select({ offers: sql<WatchOffers | null>`${tmdbWatch.regions} -> ${region}::text`, tmdbId: tmdbWatch.tmdbId, fetchedAt: tmdbWatch.fetchedAt })
    .from(film)
    .leftJoin(tmdbWatch, mayShow(now))
    .leftJoin(titleOverride, ownOverride)
    .where(and(eq(film.id, filmId), notHidden));
  if (!row) return undefined;
  if (!row.fetchedAt) return null;
  const { stream, rent, buy } = row.offers ?? { stream: [], rent: [], buy: [] };
  return { region, checked: dayOf(row.fetchedAt), link: `https://www.themoviedb.org/movie/${row.tmdbId}`, stream, rent, buy };
}

/** The day of the newest watch data that may show now, and the last day it shows, for the admin; nulls when there is none. */
export async function watchDays(db: Db, now = Date.now()): Promise<{ lastFetched: string | null; showsUntil: string | null }> {
  const [row] = await db.select({ last: max(tmdbWatch.fetchedAt) }).from(film).innerJoin(tmdbWatch, mayShow(now)).leftJoin(titleOverride, ownOverride).where(notHidden);
  if (!row?.last) return { lastFetched: null, showsUntil: null };
  return { lastFetched: dayOf(row.last), showsUntil: dayOf(row.last.getTime() + WATCH_MAX_AGE_DAYS * DAY_MS) };
}

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const refuse = (status: number, code: string, message: string) => answer(status, { error: { code, message } });

export interface WatchDeps {
  on?: () => boolean;
  runtime?: () => Promise<Pick<Runtime, 'db' | 'admitted' | 'cookieSecret'>>;
  now?: () => number;
}

/**
 * `GET /api/v1/films/{id}/watch?region=CA`: the stored services of one film in one region. It never
 * asks TMDB. A film that the age rule of the lookups refuses to the profile of the request is
 * answered like an unknown film. The route starts no profile, writes nothing, and its log names
 * neither the film nor the region.
 */
export function watchRoute({ on = watchOn, runtime = getRuntime, now = Date.now }: WatchDeps = {}) {
  async function read(req: Request, params: Promise<{ id: string }>): Promise<Response> {
    if (!on()) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
    if (['cross-site', 'same-site'].includes(req.headers.get('sec-fetch-site') ?? '')) return refuse(403, 'cross_origin', 'The request must come from this app.');
    const { id } = await params;
    const region = new URL(req.url).searchParams.get('region') ?? '';
    if (!FILM_ID.test(id) || !WATCH_REGIONS.has(region)) return refuse(400, 'invalid_request', 'The request needs a film id and a region code of two capital letters.');

    return gated(async () => {
      const { db, admitted, cookieSecret } = await runtime();
      const rule = await lookupRule({ db, admitted }, signedProfileId({ cookieSecret }, req));
      const watch = rule && !rule.only.has(id) ? undefined : await readWatch(db, id, region, now());
      if (watch === undefined) return refuse(404, 'unknown_film', 'The catalogue has no such film.');
      return answer(200, { watch } satisfies WatchAnswer);
    });
  }

  return (req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> =>
    read(req, params).catch((err: unknown) => {
      // The message of a database error holds the values of the query, so only its kind is printed.
      console.error(`[cinematch] watch 500 ${err instanceof Error ? err.constructor.name : typeof err}`);
      return refuse(500, 'server_error', 'The server could not answer this request.');
    });
}
