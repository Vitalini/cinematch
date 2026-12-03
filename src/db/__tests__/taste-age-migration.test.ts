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
import { loadProfile } from '../../server/profile.ts';
import { profileLists } from '../../server/reactions.ts';
import type { Db } from '../client.ts';
import { loadFixture } from '../load-fixture.ts';
import * as schema from '../schema.ts';

let client: PGlite;
let db: Db;
let tmp: string;
let p1: string;
let p2: string;
const [watchedThenNot, notThenLoved, lovedThenSeen, onlyNot] = ['Arrival', 'Memento', 'Primer', 'Speed'].map(byTitle) as [string, string, string, string];

type Row = { profile_id: string; film_id: string; kind: string };
const rows = async () => (await db.execute<Row & { id: number }>(sql`select id, profile_id, film_id, kind from reaction order by id`)).rows;
/** One checksum over the given rows, so "every other row is unchanged" is one comparison. */
const checksum = async (ids: readonly number[]) =>
  (await db.execute<{ h: string | null }>(sql`select md5(string_agg(x::text, ',' order by x.id)) as h from reaction x where x.id = any(${`{${ids.join(',')}}`}::bigint[])`)).rows[0]!.h;
const onAnyList = async (profileId: string, filmId: string) => Object.values(await profileLists(db, profileId)).some((list) => list.some((e) => e.film.id === filmId));
const fails = (q: ReturnType<typeof sql>) => expect(db.execute(q)).rejects.toThrow();

let before: { rows: Awaited<ReturnType<typeof rows>>; kept: number[]; keptSum: string | null; profiles: Awaited<ReturnType<typeof loadProfile>>[]; listed: boolean };

beforeAll(async () => {
  // A migrations folder without 0004, so the cases are seeded on the schema without this change;
  // the later migrations only add columns the profile code reads.
  tmp = mkdtempSync(join(tmpdir(), 'cm-mig-'));
  cpSync(fromRoot('drizzle'), tmp, { recursive: true });
  const journalPath = join(tmp, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ tag: string }> };
  journal.entries = journal.entries.filter((e) => e.tag !== '0004_taste_age');
  writeFileSync(journalPath, JSON.stringify(journal));

  client = new PGlite({ extensions: { vector, pg_trgm } });
  db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: tmp });
  await loadFixture(db);
  // Raw SQL: the typed insert would name the new column, which does not exist yet.
  [p1, p2] = (await db.execute<{ id: string }>(sql`insert into profile (label) values (null), (null) returning id`)).rows.map((r) => r.id) as [string, string];
  const at = (day: number) => `2026-01-0${day}T00:00:00Z`;
  await db.execute(sql`
    insert into reaction (profile_id, film_id, kind, rating, created_at) values
      (${p1}, ${watchedThenNot}, 'watchlist', null, ${at(1)}), (${p1}, ${watchedThenNot}, 'not_seen', null, ${at(2)}),
      (${p1}, ${notThenLoved}, 'not_seen', null, ${at(1)}), (${p1}, ${notThenLoved}, 'love', null, ${at(2)}),
      (${p1}, ${lovedThenSeen}, 'love', null, ${at(1)}), (${p1}, ${lovedThenSeen}, 'seen', 6, ${at(2)}),
      (${p1}, ${onlyNot}, 'not_seen', null, ${at(1)}),
      (${p2}, ${watchedThenNot}, 'love', null, ${at(1)}), (${p2}, ${onlyNot}, 'dislike', null, ${at(1)})`);

  const all = await rows();
  const gone = (r: Row) => r.kind === 'not_seen' || (r.profile_id === p1 && (r.film_id === watchedThenNot || r.film_id === onlyNot));
  const kept = all.filter((r) => !gone(r)).map((r) => r.id);
  before = { rows: all, kept, keptSum: await checksum(kept), profiles: await Promise.all([p1, p2].map((p) => loadProfile(db, p))), listed: await onAnyList(p1, watchedThenNot) };

  const file = readFileSync(fromRoot('drizzle', '0004_taste_age.sql'), 'utf8');
  for (const statement of file.split('--> statement-breakpoint')) if (statement.trim()) await db.execute(sql.raw(statement));
}, 60_000);

afterAll(async () => {
  await client.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('the taste and age migration', () => {
  it('deletes every row of a film whose latest mark is "not seen", which was on no list before or after', async () => {
    expect(before.listed).toBe(false);
    const after = await rows();
    expect(after.filter((r) => r.profile_id === p1 && (r.film_id === watchedThenNot || r.film_id === onlyNot))).toEqual([]);
    expect(await onAnyList(p1, watchedThenNot)).toBe(false);
  });

  it('drops only the "not seen" row under a later mark, which stays the latest', async () => {
    const after = await rows();
    expect(after.filter((r) => r.film_id === notThenLoved).map((r) => r.kind)).toEqual(['love']);
    expect(after.some((r) => r.kind === 'not_seen')).toBe(false);
  });

  it('leaves every other reaction row unchanged', async () => {
    expect((await rows()).map((r) => r.id)).toEqual(before.kept);
    expect(await checksum(before.kept)).toBe(before.keptSum);
  });

  it('gives the same taste, exclusions and liked films', async () => {
    const after = await Promise.all([p1, p2].map((p) => loadProfile(db, p)));
    expect(after).toEqual(before.profiles);
  });

  it('adds an optional year of birth from 1900 to 2100', async () => {
    await fails(sql`update profile set birth_year = 1899 where id = ${p1}`);
    await fails(sql`update profile set birth_year = 2101 where id = ${p1}`);
    await db.execute(sql`update profile set birth_year = 1900 where id = ${p1}`);
    await db.execute(sql`update profile set birth_year = null where id = ${p1}`);
    const res = await db.execute<{ birth_year: number | null }>(sql`select birth_year from profile where id = ${p1}`);
    expect(res.rows).toEqual([{ birth_year: null }]);
  });
});
