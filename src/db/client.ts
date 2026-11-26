import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { vector } from '@electric-sql/pglite-pgvector';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import * as schema from './schema.ts';
import { fromRoot } from '../paths.ts';

export const DEFAULT_DATABASE_URL = 'pglite:data/pglite';
const MIGRATIONS = fromRoot('drizzle');

/** Typed as the PGlite flavour; the Postgres driver exposes the same query API and `rows` shape. */
export type Db = PgliteDatabase<typeof schema>;
export interface DbHandle {
  db: Db;
  close(): Promise<void>;
  /** The PGlite folder, or null for `memory:` and Postgres. */
  dataDir: string | null;
  /** A gzipped tar of the PGlite data folder; null on Postgres, where `pg_dump` is the tool. */
  dump: (() => Promise<Blob>) | null;
}

export interface OpenOptions {
  /** A `dump()` archive to create the database from; the folder must be empty or new. */
  loadDataDir?: Blob;
}

/**
 * Opens the database named by `url` and applies pending migrations.
 * - `pglite:<dir>`: PGlite persisted in a folder (one process at a time).
 * - `memory:`: in-memory PGlite, for tests.
 * - `postgres://...`: a real Postgres server with pgvector and pg_trgm available.
 */
export async function openDb(url: string = process.env.DATABASE_URL || DEFAULT_DATABASE_URL, opts: OpenOptions = {}): Promise<DbHandle> {
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    const [{ default: pg }, { drizzle }, { migrate }] = await Promise.all([
      import('pg'),
      import('drizzle-orm/node-postgres'),
      import('drizzle-orm/node-postgres/migrator'),
    ]);
    const pool = new pg.Pool({ connectionString: url });
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS });
    return { db: db as unknown as Db, close: () => pool.end(), dataDir: null, dump: null };
  }

  let dataDir: string | undefined;
  if (url.startsWith('pglite:')) {
    dataDir = url.slice('pglite:'.length);
    mkdirSync(dataDir, { recursive: true });
  } else if (url !== 'memory:') {
    throw new Error(`Unsupported DATABASE_URL: ${url}`);
  }
  const [{ drizzle }, { migrate }] = await Promise.all([
    import('drizzle-orm/pglite'),
    import('drizzle-orm/pglite/migrator'),
  ]);
  const client = new PGlite({ dataDir, extensions: { vector, pg_trgm }, ...(opts.loadDataDir ? { loadDataDir: opts.loadDataDir } : {}) });
  const db = drizzle(client, { schema });
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS });
  } catch (err) {
    await client.close().catch(() => {});
    throw err;
  }
  return { db, close: () => client.close(), dataDir: dataDir ?? null, dump: () => client.dumpDataDir('gzip') as Promise<Blob> };
}

/** Parses `--dir <path>` into a pglite URL, else falls back to DATABASE_URL. */
export function urlFromArgs(argv: string[]): string | undefined {
  const i = argv.indexOf('--dir');
  const dir = i >= 0 ? argv[i + 1] : undefined;
  return dir ? `pglite:${dir}` : undefined;
}
