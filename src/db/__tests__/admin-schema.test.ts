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
import { loadFixture, loadFixtureSeries } from '../load-fixture.ts';
import * as schema from '../schema.ts';

const TABLES = ['film', 'film_text', 'film_embedding', 'film_mood', 'mood_centroid', 'person', 'genre', 'tv_series', 'reaction', 'tv_series_watch'];

let client: PGlite;
let db: Db;
let before: Record<string, string>;
let tmp: string;

const checksums = async () => {
  const out: Record<string, string> = {};
  for (const table of TABLES) {
    // Columns that later migrations add are null on the old rows; the comparison leaves them out.
    const res = await db.execute<{ h: string | null }>(
      sql`select md5(string_agg(r, ',' order by r)) as h from (select (to_jsonb(x) - array['family', 'tag_min_age', 'known', 'alt_keys', 'lane', 'views_30d', 'views_day', 'added_at', 'country_codes', 'language_codes', 'kind_buckets', 'lead_kinds'])::text r from ${sql.identifier(table)} x) t`,
    );
    out[table] = res.rows[0]!.h ?? '';
  }
  const profiles = await db.execute<{ h: string | null }>(sql`select md5(string_agg(id::text || created_at::text, ',' order by id)) as h from profile`);
  out.profile = profiles.rows[0]!.h ?? '';
  return out;
};

beforeAll(async () => {
  // A migrations folder that stops at 0002, so the fixture lands on the schema before the admin.
  tmp = mkdtempSync(join(tmpdir(), 'cm-mig-'));
  cpSync(fromRoot('drizzle'), tmp, { recursive: true });
  const journalPath = join(tmp, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ tag: string }> };
  journal.entries = journal.entries.filter((e) => Number(e.tag.slice(0, 4)) <= 2);
  writeFileSync(journalPath, JSON.stringify(journal));

  client = new PGlite({ extensions: { vector, pg_trgm } });
  db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: tmp });
  // The fixture loader names every film column of today's schema; the later film columns exist only
  // while the fixture loads, so the full migration below runs as on an old database.
  await db.execute(sql`alter table film add column alt_keys text[], add column lane text, add column views_30d integer, add column views_day date, add column added_at timestamptz, add column country_codes text[], add column language_codes text[], add column kind_buckets text[], add column lead_kinds text[]`);
  await loadFixture(db);
  await db.execute(sql`alter table film drop column alt_keys, drop column lane, drop column views_30d, drop column views_day, drop column added_at, drop column country_codes, drop column language_codes, drop column kind_buckets, drop column lead_kinds`);
  await loadFixtureSeries(db);
  // Raw SQL: the typed insert would name the new column, which does not exist yet.
  await db.execute(sql`with p as (insert into profile default values returning id) insert into reaction (profile_id, film_id, kind) select id, 'Q190525', 'love' from p`);
  before = await checksums();
  await migrate(db, { migrationsFolder: fromRoot('drizzle') });
});

afterAll(async () => {
  await client.close();
  rmSync(tmp, { recursive: true, force: true });
});

const fails = (q: ReturnType<typeof sql>) => expect(db.execute(q)).rejects.toThrow();

describe('the admin migration', () => {
  it('applies over a catalog and leaves every stored row as it was', async () => {
    expect(await checksums()).toEqual(before);
    const res = await db.execute<{ label: string | null }>(sql`select label from profile`);
    expect(res.rows).toEqual([{ label: null }]);
  });

  it('refuses a second running job', async () => {
    await db.execute(sql`insert into admin_job (kind, status) values ('sleep', 'running')`);
    await db.execute(sql`insert into admin_job (kind, status) values ('sleep', 'done')`);
    await fails(sql`insert into admin_job (kind, status) values ('prune', 'running')`);
    await db.execute(sql`update admin_job set status = 'done'`);
    await db.execute(sql`insert into admin_job (kind, status) values ('prune', 'running')`);
  });

  it('refuses an axis outside 1-5, an empty genre list and an unknown kind', async () => {
    await fails(sql`insert into title_override (kind, title_id, tone) values ('film', 'Q1', 6)`);
    await fails(sql`insert into title_override (kind, title_id, genre_buckets) values ('film', 'Q1', '{}')`);
    await fails(sql`insert into title_override (kind, title_id) values ('person', 'Q1')`);
    await db.execute(sql`insert into title_override (kind, title_id, tone, genre_buckets) values ('film', 'Q1', 5, '{drama}')`);
  });

  it('limits a profile label to 60 characters', async () => {
    await fails(sql`update profile set label = ${'x'.repeat(61)}`);
    await db.execute(sql`update profile set label = ${'x'.repeat(60)}`);
  });
});
