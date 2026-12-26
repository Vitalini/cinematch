/**
 * Builds a complete fixture catalog in one folder: films, text and embeddings from the committed
 * fixture, the fixture series, zero-shot tags from the committed prompt vectors (no model), the
 * fixture films' rows of the committed tag file over them, the derived signals, and the `origin` step
 * marked as done. The e2e server
 * runs on it, so it runs the tagged path. The command also fills the release lists, as of today.
 * `--film-images` adds invented image paths, ratings and services, for the server with TMDB data on.
 *
 *   npx tsx src/db/fixture-catalog.ts --dir data/pglite-e2e
 */
import { eq } from 'drizzle-orm';
import { isMain, runCli } from '../cli.ts';
import { applyTags, parseTagFile, readTagFile } from '../data/axes/tagfile.ts';
import { promptSet, tagFilms } from '../data/axes/zero-shot.ts';
import { derive } from '../data/derive.ts';
import type { WatchByRegion } from '../data/tmdb/watch.ts';
import { writeStep } from '../data/setup-state.ts';
import { STEP as ORIGIN_STEP } from '../data/wikidata/origin.ts';
import { openDb, urlFromArgs, type Db } from './client.ts';
import { decodeVector, loadFixture, loadFixtureReleases, loadFixtureSeries, readFixture, readFixtureEmbeddings } from './load-fixture.ts';
import { requestDay } from '../server/request-day.ts';
import { fixtureImages } from './fixture-images.ts';
import { film, filmMood, tmdbDisplay, tmdbWatch } from './schema.ts';

/** With `tags: false` the fixture keeps its zero-shot tags, as a build without the tag file does. */
export async function loadFixtureCatalog(db: Db, opts: { tags?: boolean } = {}): Promise<number> {
  const films = readFixture();
  const embeddings = readFixtureEmbeddings();
  if (!embeddings) throw new Error('fixtures/catalog/embeddings.json is missing: run npm run fixture:embed');
  await loadFixture(db, films);
  const tags = tagFilms(
    films.map((f) => ({ id: f.id, vector: decodeVector(embeddings.films[f.id]!.vector), buckets: f.genre_buckets, mpaRating: f.mpa_rating })),
    promptSet(new Map(Object.entries(embeddings.prompts).map(([t, v]) => [t, decodeVector(v)]))),
  );
  await db
    .insert(filmMood)
    .values(tags.map((t) => ({ filmId: t.film_id, ...t.axes, moods: t.moods, familyOk: t.family_ok, method: t.method, methodVersion: t.method_version })))
    .onConflictDoNothing();
  if (opts.tags !== false) {
    const tagFile = readTagFile();
    if (!tagFile) throw new Error('catalog/film-tags.jsonl is missing');
    const { withoutRow } = await applyTags(db, parseTagFile(tagFile));
    if (withoutRow) throw new Error(`catalog/film-tags.jsonl has no row for ${withoutRow} fixture films`);
  }
  await derive(db);
  await writeStep(db, ORIGIN_STEP, 'done');
  await loadFixtureSeries(db);
  return films.length;
}

const noOffer = { stream: [], rent: [], buy: [] };
/** Invented services: a few in Canada, more names than the panel shows at once in the United States, none elsewhere. */
const FIXTURE_WATCH: WatchByRegion = {
  CA: { ...noOffer, link: 'https://www.themoviedb.org/movie/1/watch?locale=CA', stream: ['Lantern Play'], rent: ['Orchard Rentals', 'Paper Reel'] },
  US: { ...noOffer, link: 'https://www.themoviedb.org/movie/1/watch?locale=US', stream: Array.from({ length: 24 }, (_, i) => `Invented Channel ${i + 1}`), buy: ['Paper Reel'] },
};

/** Paths that no image host knows, a rating that nobody gave, and services that do not exist. Each seventh film has no services data. */
async function loadFixtureTmdb(db: Db): Promise<void> {
  const films = readFixture().map(({ id }, i) => ({ id, tmdbId: i + 1 }));
  for (const { id, tmdbId } of films) await db.update(film).set({ tmdbId }).where(eq(film.id, id));
  await db.insert(tmdbWatch).values(films.filter(({ tmdbId }) => tmdbId % 7).map(({ id, tmdbId }) => ({ filmId: id, tmdbId, regions: FIXTURE_WATCH })));
  await db.insert(tmdbDisplay).values(
    films.map(({ id, tmdbId }, i) => {
      const { poster, backdrop } = fixtureImages(id);
      return { filmId: id, tmdbId, posterPath: poster ? `/poster${i}.jpg` : null, backdropPath: backdrop ? `/backdrop${i}.jpg` : null, backdropAsked: true, voteAverage: 7.4, voteCount: 1200 };
    }),
  );
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const url = urlFromArgs(process.argv);
    if (!url) throw new Error('usage: fixture-catalog --dir <folder> [--film-images]');
    const { db, close } = await openDb(url);
    try {
      console.log(`fixture catalog: ${await loadFixtureCatalog(db)} films, ${await loadFixtureReleases(db, requestDay())} releases`);
      if (process.argv.includes('--film-images')) await loadFixtureTmdb(db);
    } finally {
      await close();
    }
  });
}
