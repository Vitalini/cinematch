import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { tagCatalog } from '../../../data/axes/zero-shot.ts';
import { DAY, goodRun, sources } from '../../../data/releases/__tests__/sources.ts';
import { EMBEDDING_DIM, type Embedder } from '../../../data/embed/model.ts';
import type { Row, WikidataClient } from '../../../data/wikidata/client.ts';
import { refreshFacts } from '../../../data/wikidata/refresh.ts';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixtureCatalog } from '../../../db/fixture-catalog.ts';
import { film, filmMood, filmText, newRelease, tmdbDisplay, tmdbWatch } from '../../../db/schema.ts';
import { jobParams } from '../../../components/admin/job-format.ts';
import { t } from '../../../i18n/index.ts';
import { createPgSource } from '../../candidates.ts';
import { filmViews } from '../../films.ts';
import { writeOverride } from '../../overrides.ts';
import { createRuntime, type Runtime } from '../../runtime.ts';
import { registerCatalogJobs } from '../job-kinds.ts';
import { cancelJob, currentJob, jobKinds, settled, startJob } from '../jobs.ts';
import { jobDeps } from '../net.ts';

let h: DbHandle;
let rt: Runtime;
let embedder: Embedder;
const PRISONERS = 'Q3404003';

const cache = mkdtempSync(join(tmpdir(), 'cm-job-cache-'));
process.env.CINEMATCH_CACHE_ROOT = cache;
/** Puts a file into the folder of film images that no TMDB row names. */
const strayImage = () => {
  mkdirSync(join(cache, 'tmdb-images'), { recursive: true });
  writeFileSync(join(cache, 'tmdb-images', 'Q1-poster-0123456789ab-w154-20000'), 'x');
};
const images = () => readdirSync(join(cache, 'tmdb-images'));

/** A unit vector per text, from its characters, so the axes differ between films. */
const vectorOf = (text: string) => {
  const v = new Float32Array(EMBEDDING_DIM);
  for (let i = 0; i < text.length; i++) v[text.charCodeAt(i) % EMBEDDING_DIM]! += 1;
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
};

beforeAll(async () => {
  h = await openDb('memory:');
  // These jobs write zero-shot tags, which never replace a tag-file row: the fixture keeps zero-shot tags.
  await loadFixtureCatalog(h.db, { tags: false });
  const model = (await h.db.execute<{ model: string }>(sql`select model from film_embedding limit 1`)).rows[0]!.model;
  embedder = { model, dim: EMBEDDING_DIM, embed: async (texts) => texts.map(vectorOf) };
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => embedder });
  registerCatalogJobs();
}, 60_000);
afterAll(async () => {
  await h.close();
  rmSync(cache, { recursive: true, force: true });
});

const checksum = async (table: string) =>
  (await h.db.execute<{ h: string }>(sql`select md5(string_agg(x::text, ',' order by x::text)) as h from ${sql.identifier(table)} x`)).rows[0]!.h;
const run = async (kind: string, params: unknown = {}) => {
  const job = await startJob(rt, kind, params);
  await settled();
  return (await import('../jobs.ts')).getJob(h.db, job.id);
};

describe('catalog job kinds', () => {
  it('prune removes season items, reports films beyond the target and leaves every film row as it was', async () => {
    await h.db.execute(sql`insert into tv_series (id, title, enwiki_title) values ('Q999000555', 'Show season 2', 'Show (season 2)')`);
    const films = await checksum('film');
    const job = await run('prune', { backupFirst: false });
    expect(job).toMatchObject({ status: 'done', result: { removedSeasonItems: 1, filmsOutsideTarget: 0 } });
    expect(await checksum('film')).toBe(films);
    expect((await h.db.execute(sql`select 1 from tv_series where id = 'Q999000555'`)).rows).toHaveLength(0);
  });

  it('stale-only tagging rewrites only the film whose text changed', async () => {
    await tagCatalog(h.db, embedder);
    const before = await h.db.select().from(filmMood).where(sql`film_id <> ${PRISONERS}`).orderBy(filmMood.filmId);
    await h.db.execute(sql`update film_embedding set text_hash = 'changed', embedding = ${`[${Array.from(vectorOf('another text')).join(',')}]`}::vector where film_id = ${PRISONERS}`);
    await tagCatalog(h.db, embedder, { staleOnly: true });
    expect(await h.db.select().from(filmMood).where(sql`film_id <> ${PRISONERS}`).orderBy(filmMood.filmId)).toEqual(before);
    const [changed] = await h.db.select().from(filmMood).where(eq(filmMood.filmId, PRISONERS));
    expect(changed!.textHash).toBe('changed');
  });

  it('recomputing the axes keeps Haiku tags', async () => {
    await h.db.update(filmMood).set({ method: 'haiku', tone: 5 }).where(eq(filmMood.filmId, PRISONERS));
    const [haiku] = await h.db.select().from(filmMood).where(eq(filmMood.filmId, PRISONERS));
    expect((await run('axes-recompute', {}))?.status).toBe('done');
    const [after] = await h.db.select().from(filmMood).where(eq(filmMood.filmId, PRISONERS));
    expect({ ...after, moodFits: null }).toEqual({ ...haiku, moodFits: null });
  });

  it('refreshing facts updates a changed runtime and keeps the override on that film', async () => {
    await writeOverride(h.db, 'film', PRISONERS, { title: 'Captives' });
    const client: WikidataClient = {
      stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
      async query(q: string): Promise<Row[]> {
        if (q.includes('wikibase:sitelinks')) return [{ film: PRISONERS, sl: '80', title: 'Prisoners (2013 film)', dur: '150' }];
        if (q.includes('labelEn')) return [{ film: PRISONERS, labelEn: 'Prisoners', firstDate: '2013-09-20T00:00:00Z' }];
        return [];
      },
    };
    const r = await refreshFacts(h.db, client, { ids: [PRISONERS] });
    expect(r.updated).toBe(1);
    const [raw] = await h.db.select({ runtimeMin: film.runtimeMin, title: film.title }).from(film).where(eq(film.id, PRISONERS));
    expect(raw).toEqual({ runtimeMin: 150, title: 'Prisoners' });
    expect((await filmViews(h.db, [PRISONERS]))[0]).toMatchObject({ title: 'Captives', runtimeMin: 150 });
  });

  it('lets timers run between the batches while 500 texts are embedded', async () => {
    const cols = Object.values(getTableColumns(film)).map((c) => c.name).filter((c) => c !== 'id' && c !== 'title');
    const list = sql.raw(cols.join(', '));
    await h.db.execute(sql`insert into film (id, title, ${list}) select 'Q99900' || g, 'Copy ' || g, ${list} from film, generate_series(1000, 1499) g where id = 'Q190525'`);
    const textCols = Object.values(getTableColumns(filmText)).map((c) => c.name).filter((c) => !['film_id', 'text_en', 'text_hash'].includes(c));
    await h.db.execute(sql`insert into film_text (film_id, text_en, text_hash, ${sql.raw(textCols.join(', '))}) select f.id, 'text ' || f.id, 'h' || f.id, ${sql.raw(textCols.map((c) => `t.${c}`).join(', '))} from film f, film_text t where f.id like 'Q99900%' and t.film_id = 'Q190525'`);
    const others = () => h.db.select().from(filmMood).where(sql`film_id not like 'Q99900%' and film_id <> ${PRISONERS}`).orderBy(filmMood.filmId);
    const before = await others();
    const job = await startJob(rt, 'embed-pending', {});
    let ticks = 0;
    const done = settled();
    // Only while vectors are written: the embed step logs once, at its end, and the axes step after it reads the catalog in one query.
    const embedding = () => (currentJob()?.log ?? []).length === 0;
    const probe = (async () => {
      while (embedding() && currentJob()?.status === 'running') {
        await new Promise((r) => setTimeout(r, 0));
        ticks++;
      }
    })();
    await Promise.all([done, probe]);
    // 500 copies plus the film whose text changed in an earlier test.
    expect((await (await import('../jobs.ts')).getJob(h.db, job.id))?.result).toMatchObject({ embedded: 501 });
    // A timer fires between batches (16 batches of 32 texts); a wall-clock bound is not used, since a loaded test machine stalls any thread.
    expect(ticks).toBeGreaterThanOrEqual(10);
    // The new films get axes and mood fits; no other film's axes or fits move.
    expect(await others()).toEqual(before);
    const added = await h.db.select({ fits: filmMood.moodFits }).from(filmMood).where(sql`film_id like 'Q99900%'`);
    expect(added).toHaveLength(500);
    expect(added.every((r) => r.fits != null)).toBe(true);
  });

  it('refreshes the new releases without a model and a backup, and no film changes', async () => {
    const before = { deps: { ...jobDeps }, catalog: await Promise.all(['film', 'film_mood'].map(checksum)) };
    const dir = mkdtempSync(join(tmpdir(), 'cm-releases-job-'));
    const bare = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: () => Promise.reject(new Error('no model')) });
    const version = bare.catalogVersion;
    Object.assign(jobDeps, { cacheRoot: dir, fetch: sources(goodRun()).fetch });
    strayImage();
    try {
      const job = await startJob(bare, 'new-releases-refresh', { day: DAY });
      await settled();
      expect(images()).toEqual([]);
      expect(currentJob()).toMatchObject({ id: job.id, status: 'done', result: { skipped: false, recent: 110, soon: 70, viewsThrough: '2026-12-23' } });
      // Only a kind that changes the catalogue makes a backup first.
      expect(jobKinds().get('new-releases-refresh')!.changesCatalog).toBe(false);
      expect(readdirSync(dir)).toEqual([]);
    } finally {
      Object.assign(jobDeps, before.deps);
      rmSync(dir, { recursive: true, force: true });
    }
    expect(await h.db.$count(newRelease)).toBe(180);
    expect(bare.catalogVersion).toBe(version);
    expect(await Promise.all(['film', 'film_mood'].map(checksum))).toEqual(before.catalog);
  }, 60_000);

  describe('the TMDB display data', () => {
    const deps = { ...jobDeps };
    const asked: string[] = [];
    let onAsk = () => {};
    let dir: string;
    beforeAll(async () => {
      dir = mkdtempSync(join(tmpdir(), 'cm-tmdb-job-'));
      writeFileSync(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
      await h.db.execute(sql`update film set tmdb_id = null`);
      await h.db.execute(sql`update film set tmdb_id = substring(id from 2)::bigint % 1000000 where id in (select id from film order by id limit 5)`);
      Object.assign(jobDeps, {
        tmdbLogo: join(dir, 'logo.svg'),
        fetch: (async (url: string) => {
          asked.push(String(url));
          onAsk();
          return Response.json({ poster_path: '/p.jpg', backdrop_path: '/b.jpg', vote_average: 7, vote_count: 9, 'watch/providers': { results: {} } });
        }) as typeof fetch,
      });
      vi.stubEnv('TMDB_API_TOKEN', 'test-token');
    });
    afterAll(() => {
      Object.assign(jobDeps, deps);
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    });

    it('fetches as a job with progress in films, goes on after a cancel, and a further run asks nothing', async () => {
      onAsk = () => void (asked.length === 2 && cancelJob(currentJob()!.id));
      expect(await run('tmdb-enrich')).toMatchObject({ status: 'cancelled' });
      expect(await h.db.$count(tmdbDisplay)).toBe(2);
      onAsk = () => {};
      expect(await run('tmdb-enrich', { limit: 1 })).toMatchObject({ status: 'done', result: { stored: 1 } });
      expect(await run('tmdb-enrich')).toMatchObject({ status: 'done', result: { stored: 2 }, progress: { phase: 'films', done: 2, total: 2 } });
      expect(asked).toHaveLength(5);
      strayImage();
      const last = await run('tmdb-enrich');
      expect(images()).toEqual([]);
      expect(last).toMatchObject({ status: 'done', result: { fetched: 0 } });
      expect(asked).toHaveLength(5);
      expect(JSON.stringify(last)).not.toContain('test-token');
      expect(jobKinds().get('tmdb-enrich')).toMatchObject({ needsModel: false, changesCatalog: false });
    });

    it('purges every row with its backdrop', async () => {
      expect(await h.db.$count(tmdbDisplay, sql`backdrop_path is not null`)).toBe(5);
      strayImage();
      expect(await run('tmdb-purge')).toMatchObject({ status: 'done', result: { deleted: 10 } });
      expect(images()).toEqual([]);
      expect(await h.db.$count(tmdbDisplay)).toBe(0);
      expect(await h.db.$count(tmdbWatch)).toBe(0);
    });

    it.each([
      ['TMDB_API_TOKEN', '', 'TMDB_API_TOKEN not set'],
      ['TMDB_DISPLAY', 'off', 'TMDB_DISPLAY is off'],
    ])('ends with SKIP, no request and no row with %s=%s', async (name, value, reason) => {
      vi.stubEnv('TMDB_API_TOKEN', 'test-token');
      vi.stubEnv(name, value);
      const before = asked.length;
      expect(await run('tmdb-enrich')).toMatchObject({ status: 'done', log: [`SKIP: ${reason}`] });
      expect(asked).toHaveLength(before);
      expect((await h.db.$count(tmdbDisplay)) + (await h.db.$count(tmdbWatch))).toBe(0);
    });
  });

  it('takes what the card of every job sends, with the backup switch on and off', () => {
    const cards = Object.keys(t.admin.jobs.kinds);
    const kinds = jobKinds();
    expect(cards.filter((kind) => !kinds.has(kind))).toEqual([]);
    for (const kind of cards) {
      const { params, changesCatalog } = kinds.get(kind)!;
      for (const backupFirst of [true, false]) {
        const sent = jobParams({ kind, changesCatalog }, backupFirst, '100');
        expect(params.safeParse(sent).error?.message, `${kind}: ${JSON.stringify(sent)}`).toBeUndefined();
        expect(sent.backupFirst, kind).toBe(changesCatalog ? backupFirst : undefined);
      }
    }
  });
});
