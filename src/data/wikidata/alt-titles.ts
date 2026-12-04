/**
 * The `alt-titles` setup step: every film's original titles (P1476) and original-language labels,
 * folded the way the search index folds titles, in `film.alt_keys` when they differ from the key of
 * the film's own title. It takes the films whose `alt_keys` is still null in chunks of 300, one
 * transaction per chunk, so a stopped run resumes at the next chunk. Search and the title resolver read
 * the column (`alt-exact`, `alt-prefix`).
 */
import { asc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { film } from '../../db/schema.ts';
import { normalizeTitle } from '../../server/search.ts';
import { progress, writeStep } from '../setup-state.ts';
import type { Row, WikidataClient } from './client.ts';
import { chunks } from './ingest.ts';
import { altTitlesQuery } from './queries.ts';

export const STEP = 'alt-titles';
export const ALT_CHUNK = 300;

/** The distinct folded alternate titles that differ from the key of `title`, sorted. */
export function altKeysOf(title: string, values: readonly string[]): string[] {
  const own = normalizeTitle(title);
  return [...new Set(values.map(normalizeTitle))].filter((k) => k !== '' && k !== own).sort();
}

const valuesByFilm = (rows: Row[]) => {
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.film!, [...(out.get(r.film!) ?? []), r.value!]);
  return out;
};

/** The alternate keys of the given films, by id. */
export async function fetchAltKeys(client: WikidataClient, films: ReadonlyArray<{ id: string; title: string }>): Promise<Map<string, string[]>> {
  const values = valuesByFilm(await client.query(altTitlesQuery(films.map((f) => f.id))));
  return new Map(films.map((f) => [f.id, altKeysOf(f.title, values.get(f.id) ?? [])]));
}

export interface AltTitlesResult {
  films: number;
  withKeys: number;
  keys: number;
}

export async function storeAltTitles(db: Db, client: WikidataClient, opts: { chunk?: number; log?: (line: string) => void } = {}): Promise<AltTitlesResult> {
  const todo = await db.select({ id: film.id, title: film.title }).from(film).where(isNull(film.altKeys)).orderBy(asc(film.id));
  const r: AltTitlesResult = { films: 0, withKeys: 0, keys: 0 };
  const started = Date.now();
  for (const part of chunks(todo, opts.chunk ?? ALT_CHUNK)) {
    const keys = await fetchAltKeys(client, part);
    await db.transaction(async (tx) => {
      for (const [id, altKeys] of keys) await tx.update(film).set({ altKeys }).where(eq(film.id, id));
    });
    r.films += part.length;
    for (const k of keys.values()) {
      if (k.length > 0) r.withKeys++;
      r.keys += k.length;
    }
    opts.log?.(progress('alt-titles', r.films, todo.length, started));
  }
  await writeStep(db, STEP, 'done', { counts: { films: r.films, with_keys: r.withKeys, keys: r.keys, seconds: Math.round((Date.now() - started) / 1000) } });
  return r;
}
