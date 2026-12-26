/**
 * The `kinds` setup step: the kinds that the stored genre items, the item's class and the first
 * sentence of the article name (`src/data/kinds.ts`), for the films stored before the imports filled
 * `film.kind_buckets` and `film.lead_kinds`. Only the class needs a request. It takes the films
 * that have no answer yet in chunks of 300, one transaction per chunk, so a stopped run resumes at the
 * next chunk. Until it is done, a genre left out is checked against the ranking genres alone.
 */
import { asc, eq, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { film, filmText } from '../../db/schema.ts';
import { genreKinds, leadKinds } from '../kinds.ts';
import { progress, readStep, writeStep, type StepCounts } from '../setup-state.ts';
import type { WikidataClient } from './client.ts';
import type { GenreBucket } from './genres.ts';
import { chunks } from './ingest.ts';
import { animatedQuery } from './queries.ts';

export const STEP = 'kinds';
export const KINDS_CHUNK = 300;

/** True when every stored film was asked for its kinds. */
export const kindsReady = async (db: Db): Promise<boolean> => (await readStep(db, STEP))?.status === 'done';

/** How many films have a kind that their ranking genres lack. */
export async function kindsCoverage(db: Db) {
  const kinds = sql`(coalesce(${film.kindBuckets}, '{}') || coalesce(${film.leadKinds}, '{}'))`;
  const added = (bucket: GenreBucket) => sql<number>`count(*) filter (where ${bucket} = any(${kinds}) and not ${bucket} = any(${film.genreBuckets}))::int`;
  const [row] = await db
    .select({
      films: sql<number>`count(*)::int`,
      not_asked: sql<number>`count(*) filter (where ${film.kindBuckets} is null or ${film.leadKinds} is null)::int`,
      with_kinds: sql<number>`count(*) filter (where cardinality(${kinds}) > 0)::int`,
      wider: sql<number>`count(*) filter (where not ${kinds} <@ ${film.genreBuckets})::int`,
      added_animation: added('animation'),
      added_romance: added('romance'),
      added_horror: added('horror'),
      added_comedy: added('comedy'),
    })
    .from(film);
  return row!;
}

/** Fills the films without an answer. Returns the coverage of the whole catalogue and the number of films asked. */
export async function storeKinds(db: Db, client: WikidataClient, opts: { chunk?: number; log?: (line: string) => void } = {}): Promise<StepCounts & Awaited<ReturnType<typeof kindsCoverage>> & { asked: number }> {
  const todo = await db
    .select({ id: film.id, title: film.title, genreQids: film.genreQids, lead: filmText.leadExcerpt })
    .from(film)
    .leftJoin(filmText, eq(filmText.filmId, film.id))
    .where(or(isNull(film.kindBuckets), isNull(film.leadKinds)))
    .orderBy(asc(film.id));
  const started = Date.now();
  let asked = 0;
  for (const part of chunks(todo, opts.chunk ?? KINDS_CHUNK)) {
    const animated = new Set((await client.query(animatedQuery(part.map((f) => f.id)))).map((r) => r.film!));
    await db.transaction(async (tx) => {
      for (const f of part) await tx.update(film).set({ kindBuckets: genreKinds(f.genreQids, animated.has(f.id)), leadKinds: leadKinds(f.title, f.lead) }).where(eq(film.id, f.id));
    });
    asked += part.length;
    opts.log?.(progress(STEP, asked, todo.length, started));
  }
  const counts = { ...(await kindsCoverage(db)), asked };
  await writeStep(db, STEP, 'done', { counts });
  return counts;
}
