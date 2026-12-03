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
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { fromRoot } from '../../paths.ts';
import type { Db } from '../client.ts';
import { loadFixture } from '../load-fixture.ts';
import * as schema from '../schema.ts';

let client: PGlite;
let db: Db;
let tmp: string;
let p1: string;

/** One checksum over every profile year and reaction row, so "unchanged" is one comparison. */
const checksum = async () =>
  (
    await db.execute<{ h: string }>(sql`
      select md5(coalesce((select string_agg(x::text, ',' order by x.id) from reaction x), '') || '|' ||
                 coalesce((select string_agg(id::text || ':' || coalesce(birth_year::text, '-'), ',' order by id) from profile), '')) as h`)
  ).rows[0]!.h;
let before: string;

beforeAll(async () => {
  // A migrations folder without 0005, so the profiles are seeded on the schema without this change;
  // the later migrations only add columns the fixture loader writes.
  tmp = mkdtempSync(join(tmpdir(), 'cm-mig-'));
  cpSync(fromRoot('drizzle'), tmp, { recursive: true });
  const journalPath = join(tmp, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ tag: string }> };
  journal.entries = journal.entries.filter((e) => e.tag !== '0005_about_you');
  writeFileSync(journalPath, JSON.stringify(journal));

  client = new PGlite({ extensions: { vector, pg_trgm } });
  db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: tmp });
  await loadFixture(db);
  // Raw SQL: the typed insert would name the new column, which does not exist yet.
  [p1] = (await db.execute<{ id: string }>(sql`insert into profile (label, birth_year) values (null, 1990), (null, null) returning id`)).rows.map((r) => r.id) as [string];
  await db.execute(sql`insert into reaction (profile_id, film_id, kind, rating) values (${p1}, ${byTitle('Arrival')}, 'love', null), (${p1}, ${byTitle('Memento')}, 'seen', 7)`);
  before = await checksum();

  const file = readFileSync(fromRoot('drizzle', '0005_about_you.sql'), 'utf8');
  for (const statement of file.split('--> statement-breakpoint')) if (statement.trim()) await db.execute(sql.raw(statement));
}, 60_000);

afterAll(async () => {
  await client.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('the "About you" migration', () => {
  it('gives every existing profile no answers', async () => {
    const res = await db.execute<{ about: unknown }>(sql`select about from profile`);
    expect(res.rows).toEqual([{ about: null }, { about: null }]);
  });

  it('leaves every year of birth and every reaction row unchanged', async () => {
    expect(await checksum()).toBe(before);
  });

  it('stores only a JSON object', async () => {
    await expect(db.execute(sql`update profile set about = '[]'::jsonb where id = ${p1}`)).rejects.toThrow();
    await expect(db.execute(sql`update profile set about = '"gentle"'::jsonb where id = ${p1}`)).rejects.toThrow();
    await db.execute(sql`update profile set about = '{"intensity": "gentle"}'::jsonb where id = ${p1}`);
    const res = await db.execute<{ about: unknown }>(sql`select about from profile where id = ${p1}`);
    expect(res.rows).toEqual([{ about: { intensity: 'gentle' } }]);
  });
});
