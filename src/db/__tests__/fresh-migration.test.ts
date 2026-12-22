import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { vector } from '@electric-sql/pglite-pgvector';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fromRoot } from '../../paths.ts';
import type { Db } from '../client.ts';
import * as schema from '../schema.ts';

let client: PGlite;
let db: Db;
let tmp: string;

beforeAll(async () => {
  // The migrations before this one, so the film is stored on the older schema.
  tmp = mkdtempSync(join(tmpdir(), 'cm-mig-'));
  cpSync(fromRoot('drizzle'), tmp, { recursive: true });
  const journalPath = join(tmp, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ idx: number }> };
  journal.entries = journal.entries.filter((e) => e.idx < 8);
  writeFileSync(journalPath, JSON.stringify(journal));

  client = new PGlite({ extensions: { vector, pg_trgm } });
  db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: tmp });
  await db.execute(sql`insert into film (id, title, release_date) values ('Q900000201', 'Stored', '2025-05-01')`);
  await migrate(db, { migrationsFolder: fromRoot('drizzle') });
}, 60_000);

afterAll(async () => {
  await client.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('the fresh-films migration', () => {
  it('keeps a stored film and leaves its new columns null', async () => {
    const res = await db.execute(sql`select title, release_date::text as release_date, lane, views_30d, views_day, added_at from film`);
    expect(res.rows).toEqual([{ title: 'Stored', release_date: '2025-05-01', lane: null, views_30d: null, views_day: null, added_at: null }]);
  });

  it('stores only the fresh lane', async () => {
    await expect(db.execute(sql`update film set lane = 'other'`)).rejects.toThrow();
    await db.execute(sql`update film set lane = 'fresh'`);
  });
});
