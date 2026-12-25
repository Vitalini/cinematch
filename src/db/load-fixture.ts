import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { isMain, runCli } from '../cli.ts';
import { minAgeFor } from '../data/film-facts.ts';
import { STEP } from '../data/releases/refresh.ts';
import { addDays } from '../data/releases/window.ts';
import { writeStep } from '../data/setup-state.ts';
import { modelText, textHash, wordCount } from '../data/wikipedia/text.ts';
import { openDb, urlFromArgs, type Db } from './client.ts';
import { film, filmEmbedding, filmText, newRelease, person, tvSeries } from './schema.ts';
import { fromRoot } from '../paths.ts';
import { requestDay } from '../server/request-day.ts';

export const FIXTURE_PATH = fromRoot('fixtures', 'catalog', 'films.jsonl');
export const FIXTURE_SERIES_PATH = fromRoot('fixtures', 'catalog', 'series.jsonl');
export const FIXTURE_RELEASES_PATH = fromRoot('fixtures', 'catalog', 'new-releases.jsonl');
export const FIXTURE_EMBEDDINGS_PATH = fromRoot('fixtures', 'catalog', 'embeddings.json');
export const FIXTURE_DIR = 'data/pglite-fixture';
export const FIXTURE_CATALOG_VERSION = 'fixture-1';

const axis = z.number().int().min(1).max(5);
export const fixtureFilmSchema = z.object({
  id: z.string().regex(/^Q\d+$/),
  title: z.string().min(1),
  year: z.number().int().min(1900),
  /** The earliest day-precise publication date of `year` on Wikidata. */
  release_date: z.iso.date(),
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
  /** Folded original or alternate titles (`film.alt_keys`), for the films that have one. */
  alt_keys: z.array(z.string().min(1)).optional(),
});
export type FixtureFilm = z.infer<typeof fixtureFilmSchema>;

export function readFixture(path = FIXTURE_PATH): FixtureFilm[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => fixtureFilmSchema.parse(JSON.parse(line)));
}

const qidSchema = z.string().regex(/^Q\d+$/);
const count = z.number().int().min(1).nullable();
export const fixtureSeriesSchema = z.object({
  id: qidSchema,
  title: z.string().min(1),
  enwiki_title: z.string().min(1),
  start_year: z.number().int().min(1900),
  end_year: z.number().int().min(1900).nullable(),
  seasons: count,
  episodes: count,
  episode_runtime_min: count,
  genre_buckets: z.array(z.string()),
  primary_genre: z.string().nullable(),
  classes: z.array(qidSchema).min(1),
  sitelinks: z.number().int().nonnegative(),
  cast: z.array(z.object({ id: qidSchema, name: z.string().min(1) })),
});
export type FixtureSeries = z.infer<typeof fixtureSeriesSchema>;

export function readFixtureSeries(path = FIXTURE_SERIES_PATH): FixtureSeries[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => fixtureSeriesSchema.parse(JSON.parse(line)));
}

/** Loads the fixture series and their cast. Returns the number of series. */
export async function loadFixtureSeries(db: Db, series: FixtureSeries[] = readFixtureSeries()): Promise<number> {
  const cast = series.flatMap((s) => s.cast);
  if (cast.length > 0) await db.insert(person).values(cast).onConflictDoNothing();
  for (const s of series) {
    const row = {
      id: s.id,
      title: s.title,
      enwikiTitle: s.enwiki_title,
      startYear: s.start_year,
      endYear: s.end_year,
      seasons: s.seasons,
      episodes: s.episodes,
      episodeRuntimeMin: s.episode_runtime_min,
      genreBuckets: s.genre_buckets,
      primaryGenre: s.primary_genre,
      castQids: s.cast.map((c) => c.id),
      classes: s.classes,
      sitelinks: s.sitelinks,
      catalogVersion: FIXTURE_CATALOG_VERSION,
    };
    await db.insert(tvSeries).values(row).onConflictDoUpdate({ target: tvSeries.id, set: row });
  }
  return series.length;
}

const fixtureReleaseSchema = z.object({
  id: qidSchema,
  title: z.string().min(1),
  /** Days from the day of the load to the release: at least 5 from a window edge, so a long test run cannot cross it. */
  days: z.number().int(),
  country: z.string().nullable(),
  channels: z.array(z.enum(['cinema', 'streaming', 'tv', 'video'])),
  genre_buckets: z.array(z.string()),
  runtime_min: count,
  views_7d: count,
});

/** Fills the release lists as a refresh on `today` leaves them. The titles outside the fixture catalog are invented. Returns the number of films. */
export async function loadFixtureReleases(db: Db, today: string): Promise<number> {
  const releases = readFileSync(FIXTURE_RELEASES_PATH, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => fixtureReleaseSchema.parse(JSON.parse(line)));
  const refreshedAt = new Date(`${today}T00:00:00Z`);
  const viewsThrough = addDays(today, -2);
  const rows = releases.map((r): typeof newRelease.$inferInsert => {
    const day = addDays(today, r.days);
    return {
      id: r.id,
      title: r.title,
      article: r.title,
      releaseDate: day,
      releaseCountry: r.country,
      releases: (r.channels.length ? r.channels : [null]).map((channel) => ({ day, country: r.country, placeKind: r.country ? 'country' : 'none', channel, source: 'wikidata', revision: null })),
      channels: r.channels,
      genreBuckets: r.genre_buckets,
      runtimeMin: r.runtime_min,
      views7d: r.views_7d,
      viewsThrough,
      firstListedAt: r.days <= 0 ? refreshedAt : null,
      refreshedAt,
    };
  });
  await db.delete(newRelease);
  await db.insert(newRelease).values(rows);
  await writeStep(db, STEP, 'done', { counts: { day: today, views_through: viewsThrough } });
  return rows.length;
}

/** The model text of a fixture film: the production template with our synopsis as the lead. */
export function fixtureText(f: FixtureFilm): string {
  const genres = f.genre_buckets.map((b) => `${b.replace('_', ' ')} film`);
  return modelText({ title: f.title, year: f.year, description: null, genres, directors: f.directors }, f.synopsis);
}

/** Committed vectors of the fixture texts and of the tagger prompts, as base64 float32. */
export interface FixtureEmbeddings {
  model: string;
  dim: number;
  films: Record<string, { text_hash: string; vector: string }>;
  prompts: Record<string, string>;
}

export const encodeVector = (v: Float32Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64');
export function decodeVector(s: string): Float32Array {
  const b = Buffer.from(s, 'base64');
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

export function readFixtureEmbeddings(path = FIXTURE_EMBEDDINGS_PATH): FixtureEmbeddings | null {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as FixtureEmbeddings) : null;
}

export async function loadFixture(db: Db, films: FixtureFilm[] = readFixture()): Promise<number> {
  const people = new Map<string, string>();
  for (const f of films) f.director_qids.forEach((id, i) => people.set(id, f.directors[i] ?? id));

  const embeddings = readFixtureEmbeddings();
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
        releaseDate: f.release_date,
        runtimeMin: f.runtime_min,
        genreBuckets: f.genre_buckets,
        primaryGenre: f.primary_genre,
        directorQids: f.director_qids,
        seriesQid: f.series_qid,
        mpaRating: f.mpa_rating,
        minAge: minAgeFor(f.mpa_rating),
        sitelinks: f.sitelinks,
        ...(f.alt_keys && { altKeys: f.alt_keys }),
        catalogVersion: FIXTURE_CATALOG_VERSION,
      };
      await tx.insert(film).values(row).onConflictDoUpdate({ target: film.id, set: row });
      const textEn = fixtureText(f);
      const text = { filmId: f.id, textEn, wordCount: wordCount(textEn), textQuality: 'thin' as const, textHash: textHash(textEn) };
      await tx.insert(filmText).values(text).onConflictDoUpdate({ target: filmText.filmId, set: text });
      const e = embeddings?.films[f.id];
      if (e && e.text_hash === text.textHash) {
        const row = { filmId: f.id, model: embeddings!.model, embedding: Array.from(decodeVector(e.vector)), textHash: e.text_hash };
        await tx.insert(filmEmbedding).values(row).onConflictDoUpdate({ target: filmEmbedding.filmId, set: row });
      }
    }
  });
  return films.length;
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { db, close } = await openDb(urlFromArgs(process.argv) ?? `pglite:${FIXTURE_DIR}`);
    try {
      console.log(`fixture loaded: ${await loadFixture(db)} films, ${await loadFixtureSeries(db)} series, ${await loadFixtureReleases(db, requestDay())} releases`);
    } finally {
      await close();
    }
  });
}
