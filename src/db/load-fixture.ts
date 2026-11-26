import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { z } from 'zod';
import { isMain, runCli } from '../cli.ts';
import { minAgeFor } from '../data/film-facts.ts';
import { openDb, urlFromArgs, type Db } from './client.ts';
import { film, filmText, person } from './schema.ts';

export const FIXTURE_PATH = resolve(import.meta.dirname, '..', '..', 'fixtures', 'catalog', 'films.jsonl');
export const FIXTURE_DIR = 'data/pglite-fixture';
export const FIXTURE_CATALOG_VERSION = 'fixture-1';

const axis = z.number().int().min(1).max(5);
export const fixtureFilmSchema = z.object({
  id: z.string().regex(/^Q\d+$/),
  title: z.string().min(1),
  year: z.number().int().min(1900),
  runtime_min: z.number().int().min(60).max(300),
  mpa_rating: z.string().nullable(),
  enwiki_title: z.string().min(1),
  director_qids: z.array(z.string().regex(/^Q\d+$/)),
  directors: z.array(z.string()),
  genre_buckets: z.array(z.string()).min(1),
  primary_genre: z.string(),
  series_qid: z.string().regex(/^Q\d+$/).nullable(),
  sitelinks: z.number().int().nonnegative(),
  synopsis: z.string().refine((s) => s.split(/\s+/).length <= 40, 'synopsis longer than 40 words'),
  axes_expected: z.object({ tone: axis, pace: axis, intensity: axis, complexity: axis }),
  moods_expected: z.array(z.string()).min(1),
});
export type FixtureFilm = z.infer<typeof fixtureFilmSchema>;

export function readFixture(path = FIXTURE_PATH): FixtureFilm[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => fixtureFilmSchema.parse(JSON.parse(line)));
}

export async function loadFixture(db: Db, films: FixtureFilm[] = readFixture()): Promise<number> {
  const people = new Map<string, string>();
  for (const f of films) f.director_qids.forEach((id, i) => people.set(id, f.directors[i] ?? id));

  await db.transaction(async (tx) => {
    if (people.size > 0) {
      await tx
        .insert(person)
        .values([...people].map(([id, name]) => ({ id, name })))
        .onConflictDoNothing();
    }
    for (const f of films) {
      const row = {
        id: f.id,
        title: f.title,
        description: f.synopsis,
        enwikiTitle: f.enwiki_title,
        year: f.year,
        runtimeMin: f.runtime_min,
        genreBuckets: f.genre_buckets,
        primaryGenre: f.primary_genre,
        directorQids: f.director_qids,
        seriesQid: f.series_qid,
        mpaRating: f.mpa_rating,
        minAge: minAgeFor(f.mpa_rating),
        sitelinks: f.sitelinks,
        catalogVersion: FIXTURE_CATALOG_VERSION,
      };
      await tx.insert(film).values(row).onConflictDoUpdate({ target: film.id, set: row });
      const text = {
        filmId: f.id,
        textEn: f.synopsis,
        wordCount: f.synopsis.split(/\s+/).length,
        textQuality: 'thin' as const,
        textHash: createHash('sha256').update(f.synopsis).digest('hex'),
      };
      await tx.insert(filmText).values(text).onConflictDoUpdate({ target: filmText.filmId, set: text });
    }
  });
  return films.length;
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { db, close } = await openDb(urlFromArgs(process.argv) ?? `pglite:${FIXTURE_DIR}`);
    try {
      console.log(`fixture loaded: ${await loadFixture(db)} films`);
    } finally {
      await close();
    }
  });
}
