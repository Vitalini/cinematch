import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import type { SimilarityScale } from '../engine/scale.ts';

/**
 * The catalog scale of a reference vector depends only on the vector, on whether it is a film
 * (which leaves itself out) and on the rows of `film_embedding`. Measuring one costs a scan of every
 * embedded film, so a request with a rated profile spent most of its time on the scales of its liked
 * films. This cache keeps them in memory, keyed by a hash of the vector bytes: a re-embedded film
 * misses on its own, and the taste vector of a request is cached the same way. A stamp of the
 * embedding table guards every lookup, so no write path has to clear the cache.
 */

/** A reference vector of a request, as `CandidateSource.similarityScales` takes it. */
export type ScaleRef = { vector: Float32Array; film: boolean };

/** The key of a reference: a hash of its vector bytes and its film flag. */
export const scaleKey = (ref: ScaleRef): string =>
  createHash('sha256')
    .update(ref.film ? 'film:' : 'vector:')
    .update(new Uint8Array(ref.vector.buffer, ref.vector.byteOffset, ref.vector.byteLength))
    .digest('base64');

/**
 * At most this many entries are kept; the least recently used goes first. Far above what the
 * catalog fills (one film entry per embedded film, about 12,000 in the full catalog, at about
 * 275 bytes each): it only stops the taste and text vectors of a long-running server from growing
 * the map without end.
 */
export const SCALE_CACHE_MAX_ENTRIES = 50_000;

/**
 * The row count of `film_embedding`, its newest row version and the sum of its row versions. An
 * insert, an update (a re-embedded film) or a delete changes it, whatever path wrote it: an updated
 * row gets a new version, and a table that only lost rows has fewer of them. The sum also catches an
 * update committed after a newer transaction (a Postgres server with several writers), which leaves
 * the count and the newest version as they were.
 */
async function embeddingStamp(db: Db): Promise<string> {
  const res = await db.execute<{ n: number; v: string | null; s: string | null }>(
    sql`select count(*)::int as n, max(xmin::text::bigint)::text as v, sum(xmin::text::bigint)::text as s from film_embedding`,
  );
  const row = res.rows[0];
  return `${row?.n ?? 0}:${row?.v ?? ''}:${row?.s ?? ''}`;
}

export interface ScaleCache {
  /**
   * The scales of `refs` in order: the cached ones from memory, the rest from one `measure` call
   * in their order, then kept. A changed embedding table drops every entry first; a result measured
   * while the table changed is not kept.
   */
  scales(db: Db, refs: readonly ScaleRef[], measure: (refs: ScaleRef[]) => Promise<SimilarityScale[]>): Promise<SimilarityScale[]>;
  readonly size: number;
}

/** With `filmsOnly` the vector of a text or a taste is measured on every call and never kept. */
export function createScaleCache(maxEntries = SCALE_CACHE_MAX_ENTRIES, { filmsOnly = false } = {}): ScaleCache {
  // A Map iterates in insertion order: a hit is moved to the end, so the first key is the least recently used.
  const entries = new Map<string, SimilarityScale>();
  let stamp: string | null = null;
  return {
    get size() {
      return entries.size;
    },
    async scales(db, refs, measure) {
      const now = await embeddingStamp(db);
      if (now !== stamp) {
        entries.clear();
        stamp = now;
      }
      const keys = refs.map(scaleKey);
      const found = new Map<string, SimilarityScale>();
      const missing = new Map<string, ScaleRef>();
      refs.forEach((ref, i) => {
        const key = keys[i]!;
        const hit = entries.get(key);
        if (hit) {
          found.set(key, hit);
          entries.delete(key);
          entries.set(key, hit);
        } else if (!missing.has(key)) missing.set(key, ref);
      });
      if (missing.size > 0) {
        const measured = await measure([...missing.values()]);
        // Kept only when no lookup has seen a newer table since this one started.
        const keep = stamp === now;
        [...missing].forEach(([key, ref], n) => {
          found.set(key, measured[n]!);
          if (keep && (ref.film || !filmsOnly)) entries.set(key, measured[n]!);
        });
        for (const oldest of entries.keys()) {
          if (entries.size <= maxEntries) break;
          entries.delete(oldest);
        }
      }
      return keys.map((key) => found.get(key)!);
    },
  };
}
