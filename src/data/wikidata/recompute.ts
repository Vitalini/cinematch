/**
 * The `genres` setup step: recomputes `genre_buckets` and `primary_genre` from the stored
 * `genre_qids`, the genre closure and the film's class (animated or anime film), so a change of the
 * genre rules needs no re-ingest. Scope: films that carry the `animation` bucket and the given
 * listed films (the id list); every other film keeps the buckets of its build. The step saves the
 * closure it used, with the date, in its step record and counts the genres that moved since the
 * closure saved by the last run. Every film whose stored series is a studio canon (`NOT_A_SERIES`)
 * gets its smallest real series id from Wikidata, or none.
 */
import { eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { film } from '../../db/schema.ts';
import { readStep, writeStep } from '../setup-state.ts';
import type { WikidataClient } from './client.ts';
import { filmGenres, type GenreBucket } from './genres.ts';
import { chunks, genreClosure } from './ingest.ts';
import { animatedQuery, NOT_A_SERIES, parseRelations, relationsQuery } from './queries.ts';

export const STEP = 'genres';

/** A saved closure: genre id to its buckets, and the day it was used. */
export interface SavedClosure {
  date: string;
  genres: Record<string, GenreBucket[]>;
}

export interface GenresResult {
  /** Films in scope: with the `animation` bucket, or listed. */
  films: number;
  /** Films whose buckets or primary genre changed. */
  changed: number;
  /** Films whose primary genre changed, by the old primary genre being `animation` or not. */
  primaryFromAnimation: number;
  primaryFromOther: number;
  animatedClass: number;
  /** Genres whose buckets differ from the closure the last run saved; null on a first run. */
  movedGenres: number | null;
  /** Films whose stored series was a studio canon, and how many of them got a real series id. */
  canonSeries: number;
  realSeries: number;
}

const saveClosure = (closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>, date: string): SavedClosure => ({
  date,
  genres: Object.fromEntries([...closure].sort(([a], [b]) => (a < b ? -1 : 1)).map(([q, bs]) => [q, [...bs].sort()])),
});

/** Genres added, dropped or with other buckets between two saved closures. */
export function movedGenres(a: SavedClosure, b: SavedClosure): number {
  const ids = new Set([...Object.keys(a.genres), ...Object.keys(b.genres)]);
  return [...ids].filter((q) => (a.genres[q] ?? []).join() !== (b.genres[q] ?? []).join()).length;
}

export async function recomputeGenres(db: Db, client: WikidataClient, opts: { listed?: readonly string[]; now?: Date } = {}): Promise<GenresResult> {
  const closure = await genreClosure(client);
  const saved = saveClosure(closure, (opts.now ?? new Date()).toISOString().slice(0, 10));
  const previous = ((await readStep(db, STEP))?.cursor as { closure?: SavedClosure } | null)?.closure ?? null;
  const listed = [...(opts.listed ?? [])];
  const films = await db
    .select({ id: film.id, genreQids: film.genreQids, genreBuckets: film.genreBuckets, primaryGenre: film.primaryGenre })
    .from(film)
    .where(sql`'animation' = any(${film.genreBuckets}) or ${film.id} = any(${`{${listed.join(',')}}`}::text[])`);
  const animated = new Set<string>();
  for (const part of chunks(films.map((f) => f.id))) for (const r of await client.query(animatedQuery(part))) animated.add(r.film!);

  const r: GenresResult = {
    films: films.length,
    changed: 0,
    primaryFromAnimation: 0,
    primaryFromOther: 0,
    animatedClass: animated.size,
    movedGenres: previous ? movedGenres(previous, saved) : null,
    canonSeries: 0,
    realSeries: 0,
  };
  for (const f of films) {
    const next = filmGenres(f.genreQids, closure, animated.has(f.id));
    if (next.genreBuckets.join() === f.genreBuckets.join() && next.primaryGenre === f.primaryGenre) continue;
    await db.update(film).set(next).where(eq(film.id, f.id));
    r.changed++;
    if (next.primaryGenre !== f.primaryGenre) r[f.primaryGenre === 'animation' ? 'primaryFromAnimation' : 'primaryFromOther']++;
  }

  const canon = await db.select({ id: film.id }).from(film).where(inArray(film.seriesQid, [...NOT_A_SERIES]));
  for (const part of chunks(canon.map((f) => f.id))) {
    const relations = parseRelations(await client.query(relationsQuery(part)));
    for (const id of part) {
      const seriesQid = relations.get(id)?.seriesQid ?? null;
      await db.update(film).set({ seriesQid }).where(eq(film.id, id));
      r.canonSeries++;
      if (seriesQid) r.realSeries++;
    }
  }
  await writeStep(db, STEP, 'done', {
    cursor: { closure: saved },
    counts: {
      films: r.films,
      changed: r.changed,
      primary_from_animation: r.primaryFromAnimation,
      primary_from_other: r.primaryFromOther,
      animated_class: r.animatedClass,
      closure_genres: closure.size,
      closure_date: saved.date,
      moved_genres: r.movedGenres ?? 'first run',
      canon_series: r.canonSeries,
      real_series: r.realSeries,
    },
  });
  return r;
}
