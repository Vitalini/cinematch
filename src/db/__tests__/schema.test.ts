import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { vector } from '@electric-sql/pglite-pgvector';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { FORMAT_BUCKETS, type GenreBucket } from '../../data/wikidata/genres.ts';
import { asc, cosineDistance, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../client.ts';
import { fromRoot } from '../../paths.ts';
import { countRows } from '../count.ts';
import { loadFixture, readFixture } from '../load-fixture.ts';
import { film, filmEmbedding, profile, reaction, tmdbDisplay, tvSeries, tvSeriesWatch } from '../schema.ts';

let h: DbHandle;

beforeAll(async () => {
  h = await openDb('memory:');
});

afterAll(async () => {
  await h.close();
});

/** A unit vector along one axis, so cosine distances are easy to predict. */
function axisVector(i: number, tilt = 0): number[] {
  const v = new Array<number>(EMBEDDING_DIM).fill(0);
  v[i] = 1;
  v[(i + 1) % EMBEDDING_DIM] = tilt;
  return v;
}

describe('schema on in-memory PGlite', () => {
  it('migrates and enables vector and pg_trgm', async () => {
    const res = await h.db.execute<{ extname: string }>(sql`select extname from pg_extension order by extname`);
    expect(res.rows.map((r) => r.extname)).toEqual(expect.arrayContaining(['pg_trgm', 'vector']));
    const tables = (await countRows(h.db)).map(([name]) => name);
    expect(tables).toEqual(
      expect.arrayContaining(['film', 'film_embedding', 'film_mood', 'reaction', 'setup_step', 'tmdb_display', 'tv_series', 'tv_series_watch']),
    );
  });

  it('loads the 48-film fixture', async () => {
    expect(await loadFixture(h.db)).toBe(48);
    const counts = Object.fromEntries(await countRows(h.db));
    expect(counts.film).toBe(48);
    expect(counts.film_text).toBe(48);
    expect(counts.film_embedding).toBe(48);
    const [paddington] = await h.db.select().from(film).where(sql`${film.title} = 'Paddington 2'`);
    expect(paddington).toMatchObject({ runtimeMin: 103, mpaRating: 'PG', minAge: 8, primaryGenre: 'family' });
  });

  it('loading the fixture twice keeps 48 rows', async () => {
    await loadFixture(h.db);
    expect(Object.fromEntries(await countRows(h.db)).film).toBe(48);
  });

  it(`stores vector(${EMBEDDING_DIM}) and orders by cosine distance`, async () => {
    const [a, b, c] = readFixture().map((f) => f.id);
    await h.db.delete(filmEmbedding);
    await h.db.insert(filmEmbedding).values([
      { filmId: a!, model: 'test', embedding: axisVector(0), textHash: 'a' },
      { filmId: b!, model: 'test', embedding: axisVector(1), textHash: 'b' },
      { filmId: c!, model: 'test', embedding: axisVector(0, 0.5), textHash: 'c' },
    ]);
    const query = axisVector(0, 0.1);
    const rows = await h.db
      .select({ id: filmEmbedding.filmId, d: cosineDistance(filmEmbedding.embedding, query) })
      .from(filmEmbedding)
      .orderBy(asc(cosineDistance(filmEmbedding.embedding, query)));
    expect(rows.map((r) => r.id)).toEqual([a, c, b]);
  });

  it('rejects a vector of the wrong size', async () => {
    const [, , , d] = readFixture().map((f) => f.id);
    await expect(
      h.db.insert(filmEmbedding).values({ filmId: d!, model: 'test', embedding: [1, 0, 0], textHash: 'd' }),
    ).rejects.toThrow();
  });

  it('finds a title by trigram similarity', async () => {
    const res = await h.db.execute<{ title: string }>(
      sql`select title from film where similarity(title, ${'paddingtn 2'}) >= 0.4 order by similarity(title, ${'paddingtn 2'}) desc limit 1`,
    );
    expect(res.rows[0]?.title).toBe('Paddington 2');
  });

  it('enforces reaction kinds', async () => {
    const [p] = await h.db.insert(profile).values({}).returning();
    const filmId = readFixture()[0]!.id;
    await h.db.insert(reaction).values({ profileId: p!.id, filmId, kind: 'love' });
    await expect(
      h.db.execute(sql`insert into reaction (profile_id, film_id, kind) values (${p!.id}, ${filmId}, 'meh')`),
    ).rejects.toThrow();
  });
});

describe('fixture catalog', () => {
  const films = readFixture();

  it('has 48 unique films, 4 per mood', () => {
    expect(new Set(films.map((f) => f.id)).size).toBe(48);
    const perMood = new Map<string, number>();
    for (const f of films) perMood.set(f.moods_expected[0]!, (perMood.get(f.moods_expected[0]!) ?? 0) + 1);
    expect(perMood.size).toBe(12);
    expect([...perMood.values()].every((n) => n === 4)).toBe(true);
  });

  it('takes the first bucket that is not a format flag as the primary genre, or the flag when it is alone', () => {
    for (const f of films) expect(f.primary_genre, f.title).toBe(f.genre_buckets.find((b) => !FORMAT_BUCKETS.includes(b as GenreBucket)) ?? f.genre_buckets[0]);
  });
});

describe('the backdrop columns (0010)', () => {
  it('a database at 0009 opens with its TMDB ratings, and no row was asked for a backdrop', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cm-migrate-'));
    try {
      const old = join(dir, 'drizzle');
      cpSync(fromRoot('drizzle'), old, { recursive: true });
      const file = join(old, 'meta', '_journal.json');
      const journal = JSON.parse(readFileSync(file, 'utf8')) as { entries: Array<{ idx: number }> };
      writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= 9) }));
      const client = new PGlite({ dataDir: join(dir, 'pglite'), extensions: { vector, pg_trgm } });
      await migrate(drizzle(client), { migrationsFolder: old });
      await client.exec(`
        insert into film (id, title) values ('Q1', 'One'), ('Q2', 'Two'), ('Q3', 'Three');
        insert into tmdb_display (film_id, tmdb_id, poster_path, vote_average, vote_count) values ('Q1', 1, '/a.jpg', 7.5, 10), ('Q2', 2, null, 6.5, 20), ('Q3', 3, '/c.jpg', 5.5, 30);`);
      await expect(client.query('select backdrop_path from tmdb_display')).rejects.toThrow();
      await client.close();
      const now = await openDb(`pglite:${join(dir, 'pglite')}`);
      const rows = await now.db.select().from(tmdbDisplay).orderBy(tmdbDisplay.filmId);
      await now.close();
      expect(rows.map((r) => [r.voteAverage, r.posterPath, r.backdropPath, r.backdropAsked])).toEqual([[7.5, '/a.jpg', null, false], [6.5, null, null, false], [5.5, '/c.jpg', null, false]]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('series tables', () => {
  it('checks the rating and the seasons, and deletes watch rows with the profile or the series', async () => {
    await h.db.insert(tvSeries).values([{ id: 'Q900000101', title: 'One' }, { id: 'Q900000102', title: 'Two' }]);
    const [p] = await h.db.insert(profile).values({}).returning();
    await h.db.insert(tvSeriesWatch).values([{ profileId: p!.id, seriesId: 'Q900000101', rating: 10 }, { profileId: p!.id, seriesId: 'Q900000102', seasonsSeen: 2 }]);
    await expect(h.db.update(tvSeriesWatch).set({ seasonsSeen: 0 })).rejects.toThrow();
    await h.db.delete(tvSeries).where(sql`${tvSeries.id} = 'Q900000102'`);
    expect(await h.db.select().from(tvSeriesWatch)).toHaveLength(1);
    await h.db.delete(profile).where(sql`${profile.id} = ${p!.id}`);
    expect(await h.db.select().from(tvSeriesWatch)).toEqual([]);
    await h.db.delete(tvSeries);
  });
});
