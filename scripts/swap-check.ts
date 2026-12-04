/**
 * Before the data swap of a catalogue rollout: the next folder must hold the live folder's
 * profile-side data, so no profile, rating or admin change made after the copy is lost.
 *
 *   npm run swap:check -- --live <live PGlite folder> --next <next PGlite folder>
 *
 * Opens both folders with PGlite directly (no migrations, one read-only transaction each) and
 * compares each table's row count and latest timestamp. Prints `SWAP OK`, else each table that
 * differs, and exits with 1.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { vector } from '@electric-sql/pglite-pgvector';
import { isMain, runCli } from '../src/cli.ts';

/** The profile-side tables and the latest moment a row of each was written. */
export const SWAP_TABLES: Readonly<Record<string, string>> = {
  profile: 'greatest(created_at, last_seen_at)',
  reaction: 'created_at',
  profile_taste: 'updated_at',
  tv_series_watch: 'greatest(marked_at, updated_at)',
  title_override: 'updated_at',
  admin_title: 'added_at',
  admin_job: 'greatest(created_at, started_at, finished_at, heartbeat_at)',
};

/** A table's row count and latest timestamp; null when the folder has no such table. */
export type TableState = { rows: number; latest: string | null } | null;

/** Reads every `SWAP_TABLES` table of one PGlite folder in a read-only transaction. */
export async function readTables(dataDir: string): Promise<Record<string, TableState>> {
  if (!existsSync(join(dataDir, 'PG_VERSION'))) throw new Error(`not a PGlite folder: ${dataDir}`);
  const pg = new PGlite({ dataDir, extensions: { vector, pg_trgm } });
  try {
    return await pg.transaction(async (tx) => {
      await tx.exec('set transaction read only');
      const out: Record<string, TableState> = {};
      for (const [table, at] of Object.entries(SWAP_TABLES)) {
        const { rows: found } = await tx.query<{ ok: boolean }>('select to_regclass($1) is not null as ok', [`public.${table}`]);
        if (!found[0]!.ok) {
          out[table] = null;
          continue;
        }
        const { rows } = await tx.query<{ rows: number; latest: string | null }>(`select count(*)::int as rows, max(${at})::text as latest from ${table}`);
        out[table] = rows[0]!;
      }
      return out;
    });
  } finally {
    await pg.close();
  }
}

const show = (s: TableState) => (s ? `${s.rows} rows, latest ${s.latest ?? 'none'}` : 'no table');

/** One line per table whose state differs between the two folders; empty when they match. */
export function compareTables(live: Record<string, TableState>, next: Record<string, TableState>): string[] {
  return Object.keys(SWAP_TABLES).flatMap((table) => {
    const [a, b] = [live[table] ?? null, next[table] ?? null];
    return JSON.stringify(a) === JSON.stringify(b) ? [] : [`${table}: live ${show(a)}; next ${show(b)}`];
  });
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { values } = parseArgs({ options: { live: { type: 'string' }, next: { type: 'string' } } });
    if (!values.live || !values.next) throw new Error('usage: swap:check -- --live <folder> --next <folder>');
    const differences = compareTables(await readTables(values.live), await readTables(values.next));
    if (differences.length === 0) {
      console.log('SWAP OK');
      return;
    }
    for (const line of differences) console.log(`SWAP DIFFERS ${line}`);
    process.exitCode = 1;
  });
}
