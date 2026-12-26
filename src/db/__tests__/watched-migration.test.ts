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

const OLD_KINDS = ['love', 'dislike', 'not_seen', 'watchlist', 'watch_now', 'seen', 'not_this', 'hide'];

let client: PGlite;
let db: Db;
let tmp: string;

const rows = async () => (await db.execute(sql`select * from reaction order by id`)).rows;
const insert = (kind: string) => db.execute(sql`insert into reaction (profile_id, film_id, kind, rating) select id, 'Q1', ${kind}, ${kind === 'seen' ? 7 : null} from profile`);
let before: unknown[];

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'cm-mig-'));
  cpSync(fromRoot('drizzle'), tmp, { recursive: true });
  const journalPath = join(tmp, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ tag: string }> };
  journal.entries = journal.entries.filter((e) => Number(e.tag.slice(0, 4)) < 11);
  writeFileSync(journalPath, JSON.stringify(journal));

  client = new PGlite({ extensions: { vector, pg_trgm } });
  db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: tmp });
  await db.execute(sql`insert into film (id, title) values ('Q1', 'Stored')`);
  await db.execute(sql`insert into profile (label) values (null)`);
  for (const kind of OLD_KINDS) await insert(kind);
  before = await rows();
  await expect(insert('watched')).rejects.toThrow();
  await migrate(db, { migrationsFolder: fromRoot('drizzle') });
}, 60_000);

afterAll(async () => {
  await client.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('the migration that adds the kind "watched"', () => {
  it('changes no stored reaction', async () => {
    expect(before).toHaveLength(OLD_KINDS.length);
    expect(await rows()).toEqual(before);
  });

  it('stores the new kind, and still no unknown one', async () => {
    await insert('watched');
    await expect(insert('other')).rejects.toThrow();
  });
});
