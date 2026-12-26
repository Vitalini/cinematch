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
import { loadFixture } from '../load-fixture.ts';
import * as schema from '../schema.ts';

const FILM_TABLES = ['film', 'film_mood', 'film_embedding'];

let client: PGlite;
let db: Db;
let tmp: string;
let before: unknown[];

/** Row count and checksum of each film table. */
async function checksums(): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const table of FILM_TABLES) {
    const res = await db.execute(
      sql`select count(*)::int as n, md5(string_agg(r, '|' order by r)) as sum from (select (to_jsonb(x) - array['country_codes', 'language_codes', 'kind_buckets', 'lead_kinds'])::text r from ${sql.identifier(table)} x) t`,
    );
    out.push(res.rows[0]);
  }
  return out;
}

beforeAll(async () => {
  // The migrations before this one, so the films are stored on the older schema.
  tmp = mkdtempSync(join(tmpdir(), 'cm-mig-'));
  cpSync(fromRoot('drizzle'), tmp, { recursive: true });
  const journalPath = join(tmp, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ idx: number }> };
  journal.entries = journal.entries.filter((e) => e.idx < 9);
  writeFileSync(journalPath, JSON.stringify(journal));

  client = new PGlite({ extensions: { vector, pg_trgm } });
  db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: tmp });
  // The fixture loader names every film column of today's schema.
  await db.execute(sql`alter table film add column country_codes text[], add column language_codes text[], add column kind_buckets text[], add column lead_kinds text[]`);
  await loadFixture(db);
  await db.execute(sql`alter table film drop column country_codes, drop column language_codes, drop column kind_buckets, drop column lead_kinds`);
  await db.execute(sql`
    insert into film_mood (film_id, tone, pace, intensity, complexity, method, method_version)
    select id, 3, 3, 3, 3, 'zero_shot', 'test' from film`);
  before = await checksums();
  await migrate(db, { migrationsFolder: fromRoot('drizzle') });
}, 60_000);

afterAll(async () => {
  await client.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('the new-release migration', () => {
  it('adds an empty table and leaves the film tables as they were', async () => {
    expect(await db.select().from(schema.newRelease)).toEqual([]);
    expect(before).toEqual(FILM_TABLES.map(() => ({ n: 48, sum: expect.any(String) })));
    expect(await checksums()).toEqual(before);
  });

  it('stores a film that is not in the catalogue, once', async () => {
    const row = { id: 'Q900000301', title: 'Listed', article: 'Listed (film)', releaseDate: '2026-12-04', refreshedAt: new Date('2026-12-24T06:00:00Z') };
    await db.insert(schema.newRelease).values(row);
    expect(await db.select().from(schema.newRelease)).toMatchObject([
      { ...row, releaseCountry: null, releases: [], channels: [], channelEvidence: {}, genreBuckets: [], views7d: null, firstListedAt: null },
    ]);
    await expect(db.insert(schema.newRelease).values(row)).rejects.toThrow();
  });
});
