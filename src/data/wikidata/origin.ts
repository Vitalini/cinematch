/**
 * The `origin` setup step: the countries of origin and the original languages of the films stored
 * before the imports filled `film.country_codes` and `film.language_codes`. It takes the films that
 * have no answer yet in chunks of 300, one transaction per chunk, so a stopped run resumes at the
 * next chunk. A request that names a country or a language is served only after this step is done.
 */
import { asc, eq, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { film } from '../../db/schema.ts';
import { progress, readStep, writeStep, type StepCounts } from '../setup-state.ts';
import type { WikidataClient } from './client.ts';
import { chunks } from './ingest.ts';
import { parseOrigins } from './origin-table.ts';
import { originQuery } from './queries.ts';

export const STEP = 'origin';
export const ORIGIN_CHUNK = 300;

/** True when every stored film was asked for its countries and languages. */
export const originReady = async (db: Db): Promise<boolean> => (await readStep(db, STEP))?.status === 'done';

/** How much of the catalogue has the facts. */
export async function originCoverage(db: Db) {
  const mapped = (column: typeof film.countryCodes | typeof film.languageCodes) => sql<number>`count(*) filter (where exists (select 1 from unnest(${column}) c where c !~ '^Q[0-9]+$'))::int`;
  const [row] = await db
    .select({
      films: sql<number>`count(*)::int`,
      not_asked: sql<number>`count(*) filter (where ${film.countryCodes} is null or ${film.languageCodes} is null)::int`,
      with_country: mapped(film.countryCodes),
      with_language: mapped(film.languageCodes),
      no_country: sql<number>`count(*) filter (where cardinality(${film.countryCodes}) = 0)::int`,
      no_language: sql<number>`count(*) filter (where cardinality(${film.languageCodes}) = 0)::int`,
    })
    .from(film);
  return row!;
}

/** Fills the films without an answer. Returns the coverage of the whole catalogue and the number of films asked. */
export async function storeOrigins(db: Db, client: WikidataClient, opts: { chunk?: number; log?: (line: string) => void } = {}): Promise<StepCounts & Awaited<ReturnType<typeof originCoverage>> & { asked: number }> {
  const todo = await db.select({ id: film.id }).from(film).where(or(isNull(film.countryCodes), isNull(film.languageCodes))).orderBy(asc(film.id));
  const started = Date.now();
  let asked = 0;
  for (const part of chunks(todo, opts.chunk ?? ORIGIN_CHUNK)) {
    const qids = part.map((f) => f.id);
    const origins = parseOrigins(await client.query(originQuery(qids)), qids);
    await db.transaction(async (tx) => {
      for (const [id, codes] of origins) await tx.update(film).set(codes).where(eq(film.id, id));
    });
    asked += part.length;
    opts.log?.(progress(STEP, asked, todo.length, started));
  }
  const counts = { ...(await originCoverage(db)), asked };
  await writeStep(db, STEP, 'done', { counts });
  return counts;
}
