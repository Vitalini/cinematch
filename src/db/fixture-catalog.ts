/**
 * Builds a complete fixture catalog in one folder: films, text and embeddings from the committed
 * fixture, the fixture series, zero-shot tags from the committed prompt vectors (no model), the
 * fixture films' rows of the committed tag file over them, the derived signals, and the `origin` step
 * marked as done. The e2e server
 * runs on it, so it runs the tagged path. The command also fills the release lists, as of today.
 * `--film-images` adds invented image paths and ratings, for the server with film images on.
 *
 *   npx tsx src/db/fixture-catalog.ts --dir data/pglite-e2e
 */
import { isMain, runCli } from '../cli.ts';
import { applyTags, parseTagFile, readTagFile } from '../data/axes/tagfile.ts';
import { promptSet, tagFilms } from '../data/axes/zero-shot.ts';
import { derive } from '../data/derive.ts';
import { writeStep } from '../data/setup-state.ts';
import { STEP as ORIGIN_STEP } from '../data/wikidata/origin.ts';
import { openDb, urlFromArgs, type Db } from './client.ts';
import { decodeVector, loadFixture, loadFixtureReleases, loadFixtureSeries, readFixture, readFixtureEmbeddings } from './load-fixture.ts';
import { requestDay } from '../server/request-day.ts';
import { fixtureImages } from './fixture-images.ts';
import { filmMood, tmdbDisplay } from './schema.ts';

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

/** Paths that no image host knows, and a rating that nobody gave. */
async function loadFixtureImages(db: Db): Promise<void> {
  await db.insert(tmdbDisplay).values(
    readFixture().map(({ id }, i) => {
      const { poster, backdrop } = fixtureImages(id);
      return { filmId: id, tmdbId: i + 1, posterPath: poster ? `/poster${i}.jpg` : null, backdropPath: backdrop ? `/backdrop${i}.jpg` : null, backdropAsked: true, voteAverage: 7.4, voteCount: 1200 };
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
      if (process.argv.includes('--film-images')) await loadFixtureImages(db);
    } finally {
      await close();
    }
  });
}
