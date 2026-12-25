import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../../data/embed/model.ts';
import { fixtureFetch } from '../../../data/fixture-fetch.ts';
import { FILM, networkFetch, SEASON, SERIES } from '../../../data/wikidata/__tests__/fixtures/one-title-network.ts';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixtureCatalog } from '../../../db/fixture-catalog.ts';
import { adminTitle, film, filmEmbedding, filmMood, filmText, tvSeries } from '../../../db/schema.ts';
import { createPgSource } from '../../candidates.ts';
import { createScaleCache } from '../../scale-cache.ts';
import { createRuntime, type Runtime } from '../../runtime.ts';
import { queryIndex } from '../../search.ts';
import { addTitle, lookup, previewTitle } from '../add-title.ts';
import { ensureJobKinds } from '../jobs-api.ts';
import { getJob, settled, startJob } from '../jobs.ts';
import { jobDeps } from '../net.ts';

let h: DbHandle;
let rt: Runtime;
let cacheRoot: string;
const PRISONERS = 'Q3404003';

const vectorOf = (text: string) => {
  const v = new Float32Array(EMBEDDING_DIM);
  for (let i = 0; i < text.length; i++) v[text.charCodeAt(i) % EMBEDDING_DIM]! += 1;
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
};

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  // Both titles are in the fixture catalog; the tests add them back.
  await h.db.delete(film).where(eq(film.id, FILM));
  await h.db.delete(tvSeries).where(eq(tvSeries.id, SERIES));
  const model = (await h.db.execute<{ model: string }>(sql`select model from film_embedding limit 1`)).rows[0]!.model;
  const embedder: Embedder = { model, dim: EMBEDDING_DIM, embed: async (texts) => texts.map(vectorOf) };
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => embedder });
  cacheRoot = mkdtempSync(join(tmpdir(), 'cinematch-add-'));
  Object.assign(jobDeps, { cacheRoot, fetch: networkFetch() });
  ensureJobKinds();
}, 60_000);
afterAll(async () => {
  await h.close();
  rmSync(cacheRoot, { recursive: true, force: true });
});

const add = async (runtime: Runtime, qid: string) => {
  const job = await addTitle(runtime, { qid, input: 'qid' });
  await settled();
  return getJob(h.db, job.id);
};
const snapshot = async () => ({
  moods: (await h.db.execute(sql`select film_id, tone, pace, intensity, complexity, moods, mood_fits from film_mood where film_id <> ${FILM} order by film_id`)).rows,
  signals: (await h.db.execute(sql`select id, quality, quality_pct, pop_pct from film where id <> ${FILM} order by id`)).rows,
  centroids: (await h.db.execute(sql`select mood_id, embedding::text, n_films from mood_centroid order by mood_id`)).rows,
});

describe('add a title', () => {
  it('looks up by name, Q-id and English Wikipedia URL', async () => {
    expect((await lookup({ q: 'die hard' })).results.map((r) => r.id)).toEqual([FILM, 'Q1191442']);
    expect(await lookup({ qid: FILM })).toEqual({ results: [{ id: FILM, label: 'Die Hard', description: '1988 film directed by John McTiernan' }] });
    expect((await lookup({ url: 'https://en.m.wikipedia.org/wiki/Die_Hard' })).results.map((r) => r.id)).toEqual([FILM]);
  });

  it('previews the facts and warns about season items and stored titles', async () => {
    expect(await previewTitle(rt, FILM)).toMatchObject({
      kind: 'film',
      title: 'Die Hard',
      year: 1988,
      runtimeMin: 131,
      article: 'https://en.wikipedia.org/wiki/Die_Hard',
      warnings: [],
      addable: true,
    });
    expect((await previewTitle(rt, FILM)).people.length).toBeGreaterThan(0);
    expect(await previewTitle(rt, SEASON)).toMatchObject({ kind: 'season', warnings: ['season_item'], addable: false });
    expect(await previewTitle(rt, PRISONERS)).toMatchObject({ warnings: expect.arrayContaining(['already_in_catalog']), addable: false });
  });

  it('adds a film with text, vector and axes, makes it searchable, and moves no other film', async () => {
    const before = await snapshot();
    // A warm scale cache follows the new film with no call to clear it.
    const cached = createPgSource(h.db, createScaleCache());
    const [prisoners] = await rt.source.films([PRISONERS]);
    const refs = [
      { vector: prisoners!.embedding, film: true },
      { vector: prisoners!.embedding, film: false },
    ];
    const warm = await cached.similarityScales(refs);
    const job = await add(rt, FILM);
    expect(job).toMatchObject({ status: 'done', result: { kind: 'film', id: FILM, title: 'Die Hard', embedded: true } });
    expect(queryIndex(await rt.searchIndex(), 'die hard', { limit: 5 }).map((x) => x.id)).toContain(FILM);
    expect(await h.db.$count(filmText, eq(filmText.filmId, FILM))).toBe(1);
    expect((await h.db.select({ c: film.countryCodes, l: film.languageCodes }).from(film).where(eq(film.id, FILM)))[0]).toEqual({ c: ['US'], l: ['de', 'en'] });
    expect(await h.db.$count(filmEmbedding, eq(filmEmbedding.filmId, FILM))).toBe(1);
    const [mood] = await h.db.select().from(filmMood).where(eq(filmMood.filmId, FILM));
    expect(mood?.moodFits).not.toBeNull();
    const [row] = await h.db.select({ q: film.qualityPct, p: film.popPct }).from(film).where(eq(film.id, FILM));
    expect(row!.q).not.toBeNull();
    expect((await rt.source.films([FILM]))[0]?.mood).not.toBeNull();
    expect(await h.db.select({ input: adminTitle.input }).from(adminTitle).where(eq(adminTitle.titleId, FILM))).toEqual([{ input: 'qid' }]);
    expect(await snapshot()).toEqual(before);
    const after = await cached.similarityScales(refs);
    expect(after).toEqual(await createPgSource(h.db).similarityScales(refs));
    expect(after).not.toEqual(warm);
  });

  it('answers already_in_catalog for a stored id', async () => {
    await expect(addTitle(rt, { qid: FILM, input: 'search' })).rejects.toMatchObject({ status: 409, code: 'already_in_catalog' });
  });

  it('without the model stores a searchable film that joins the picks after "Embed pending titles"', async () => {
    await h.db.delete(film).where(eq(film.id, FILM));
    await h.db.delete(adminTitle).where(eq(adminTitle.titleId, FILM));
    const offline = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: () => Promise.reject(new Error('not cached')) });
    expect(await add(offline, FILM)).toMatchObject({ status: 'done', result: { embedded: false } });
    expect(queryIndex(await offline.searchIndex(), 'die hard', { limit: 5 }).map((x) => x.id)).toContain(FILM);
    expect(await h.db.$count(filmEmbedding, eq(filmEmbedding.filmId, FILM))).toBe(0);
    // No vector, so not a candidate yet.
    expect(await rt.source.films([FILM])).toEqual([]);
    await startJob(rt, 'embed-pending', { backupFirst: false });
    await settled();
    expect((await rt.source.films([FILM]))[0]?.mood).toBeTruthy();
  });

  it('marks the title as added before the long steps and removes both after a failure', async () => {
    await h.db.delete(film).where(eq(film.id, FILM));
    await h.db.delete(adminTitle).where(eq(adminTitle.titleId, FILM));
    const markedDuringEmbed: number[] = [];
    const failing: Embedder = {
      model: (await h.db.execute<{ model: string }>(sql`select model from film_embedding limit 1`)).rows[0]!.model, dim: EMBEDDING_DIM,
      embed: async (texts) => {
        // The runtime's warm-up call passes; the film's own text fails.
        if (!texts.some((x) => /die hard/i.test(x))) return texts.map(vectorOf);
        markedDuringEmbed.push(await h.db.$count(adminTitle, eq(adminTitle.titleId, FILM)));
        throw new Error('embedder broke');
      },
    };
    const broken = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => failing });
    expect(await add(broken, FILM)).toMatchObject({ status: 'failed', error: expect.stringContaining('embedder broke') });
    expect(markedDuringEmbed.length).toBeGreaterThan(0);
    expect(markedDuringEmbed.every((n) => n === 1)).toBe(true);
    expect(await h.db.$count(film, eq(film.id, FILM))).toBe(0);
    expect(await h.db.$count(adminTitle, eq(adminTitle.titleId, FILM))).toBe(0);
  });

  it('adds a series and refuses a season item', async () => {
    expect(await add(rt, SERIES)).toMatchObject({ status: 'done', result: { kind: 'series', id: SERIES, title: 'Breaking Bad' } });
    expect(await h.db.select({ episodes: tvSeries.episodes }).from(tvSeries).where(eq(tvSeries.id, SERIES))).toEqual([{ episodes: 62 }]);
    expect(queryIndex(await rt.searchIndex(), 'breaking bad', { limit: 5 }).map((x) => x.id)).toContain(SERIES);
    const season = await add(rt, SEASON);
    expect(season).toMatchObject({ status: 'failed', error: expect.stringContaining('season item') });
  });
});

describe('fixture fetch', () => {
  it('answers a recorded request and throws fixture_missing for any other', async () => {
    const f = fixtureFetch([{ url: 'https://example.org/a', body: { ok: true } }]);
    expect(await (await f('https://example.org/a')).json()).toEqual({ ok: true });
    await expect(f('https://example.org/b')).rejects.toMatchObject({ code: 'fixture_missing' });
    await expect(f('https://example.org/a', { method: 'POST', body: 'x' })).rejects.toMatchObject({ code: 'fixture_missing' });
  });
});
