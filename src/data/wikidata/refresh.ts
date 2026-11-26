import { asc } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { film } from '../../db/schema.ts';
import { writeStep } from '../setup-state.ts';
import type { WikidataClient } from './client.ts';
import { chunks, detailRows, genreClosure, upsertFilms, writeGenres, writePeople } from './ingest.ts';
import { entryQuery, parsePool } from './queries.ts';

export const REFRESH_STEP = 'facts-refresh';

/**
 * Fetches the facts of stored films again, by id, with the same detail queries as `ingest`, and
 * upserts them. No pool query: the selection stays as it is. A film whose item lost its English
 * article is left as stored. Admin overrides live in their own table and are not touched.
 */
export async function refreshFacts(
  db: Db,
  client: WikidataClient,
  opts: { ids?: string[]; log?: (l: string) => void; between?: () => Promise<void>; now?: () => Date } = {},
): Promise<{ films: number; updated: number }> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const stored = await db.select({ id: film.id, runtimeMin: film.runtimeMin }).from(film).orderBy(asc(film.id));
  const runtimeOf = new Map(stored.map((r) => [r.id, r.runtimeMin]));
  const ids = opts.ids ?? stored.map((r) => r.id);
  await writeStep(db, REFRESH_STEP, 'running', { counts: { films: ids.length } });
  const closure = await genreClosure(client);
  const catalogVersion = `wd-${now().toISOString().slice(0, 10)}`;
  let updated = 0;
  for (const part of chunks(ids)) {
    // A missing duration keeps the stored runtime, so a refresh never empties a known value.
    const entries = parsePool(await client.query(entryQuery(part))).map((e) => (Number.isFinite(e.runtimeMin) ? e : { ...e, runtimeMin: runtimeOf.get(e.id) ?? e.runtimeMin }));
    const rows = await detailRows(client, entries, closure, now(), catalogVersion);
    await upsertFilms(db, rows);
    await writePeople(db, client, rows);
    await writeGenres(db, client, rows, closure);
    updated += rows.length;
    log(`facts-refresh: ${updated} of ${ids.length} films`);
    await opts.between?.();
  }
  await writeStep(db, REFRESH_STEP, 'done', { counts: { films: ids.length, updated } });
  return { films: ids.length, updated };
}
