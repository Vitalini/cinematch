import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { count, sql } from 'drizzle-orm';
import { z } from 'zod';
import { loadEnv } from '../../config/env.ts';
import { tagCatalog } from '../../data/axes/zero-shot.ts';
import { derive, deriveMoodFits } from '../../data/derive.ts';
import { embedFilms } from '../../data/embed/embed.ts';
import type { Embedder } from '../../data/embed/model.ts';
import { refreshReleases, releasesSummary } from '../../data/releases/refresh.ts';
import { readStep } from '../../data/setup-state.ts';
import { enrichTmdb, skipReason } from '../../data/tmdb/enrich.ts';
import { purgeTmdb } from '../../data/tmdb/purge.ts';
import { checkFreshClosure, freshSummary, refreshFresh } from '../../data/wikidata/fresh.ts';
import { ingest } from '../../data/wikidata/ingest.ts';
import { refreshFacts, REFRESH_STEP } from '../../data/wikidata/refresh.ts';
import { ingestSeries, pruneSeasonItems, SERIES_STEP } from '../../data/wikidata/series.ts';
import { fetchPlots, plotTitles, STEP as PLOT_STEP } from '../../data/wikipedia/plot.ts';
import { buildText } from '../../data/wikipedia/text.ts';
import type { Db } from '../../db/client.ts';
import { film } from '../../db/schema.ts';
import { trySweepFilmImages } from '../film-images/sweep.ts';
import { requestDay } from '../request-day.ts';
import { registerJobKind, type JobContext } from './jobs.ts';
import { articleViews, cachedWikidata, jobDeps, tmdb, wikidata, wikipedia } from './net.ts';

/** The server's embedder with a yield before each batch, so requests run between batches. */
async function yieldingEmbedder(ctx: JobContext): Promise<Embedder> {
  const e = await ctx.rt.embedder();
  return { ...e, embed: async (texts) => (await ctx.yieldToLoop(), e.embed(texts)) };
}

/** The film target the last `ingest` ran with, else the number of stored films. */
async function storedTarget(db: Db, step: string): Promise<number> {
  const counts = (await readStep(db, step))?.counts as { target?: number } | null | undefined;
  if (counts?.target) return counts.target;
  const [{ n }] = (await db.select({ n: count() }).from(film)) as [{ n: number }];
  return n;
}

/** Films per transaction when the server itself adds them. PGlite has one connection, so requests wait for a whole chunk. */
const LIVE_CHUNK = 10;

const backupFirst = z.boolean().default(true);
const noParams = z.object({ backupFirst }).strict();

/** Text, vectors, axes for new or changed texts, then signals and centroids: what follows new facts. */
async function afterFacts(ctx: JobContext): Promise<Record<string, unknown>> {
  const { db } = ctx.rt;
  const log = (l: string) => ctx.log(l);
  ctx.step('text');
  const text = await buildText(db, wikipedia(), { log });
  ctx.step('embed');
  const embedded = await embedFilms(db, await yieldingEmbedder(ctx), { log });
  ctx.step('axes');
  const axes = await tagCatalog(db, await ctx.rt.embedder(), { log, staleOnly: true });
  await ctx.yieldToLoop();
  ctx.step('derive');
  const derived = await derive(db, { log });
  return { text: text.films, embedded: embedded.embedded, tagged: axes.films, centroids: derived.centroids };
}

/** A fresh cache folder per job, so a refresh fetches new answers; kept on failure for "Run again". */
async function withFreshCache<T>(ctx: JobContext, run: (cacheDir: string) => Promise<T>): Promise<T> {
  const dir = join(jobDeps.cacheRoot, 'wikidata-refresh', ctx.id);
  const out = await run(dir);
  rmSync(dir, { recursive: true, force: true });
  return out;
}

export function registerCatalogJobs(): void {
  if (loadEnv().ADMIN_TEST_JOBS) {
    registerJobKind('sleep', {
      label: 'Sleep (test)',
      params: z.object({ seconds: z.number().int().min(0).max(600).default(5), fail: z.boolean().default(false) }).strict(),
      needsModel: false,
      network: false,
      changesCatalog: false,
      async run(ctx, { seconds, fail }) {
        for (let i = 1; i <= seconds; i++) {
          await new Promise((r) => setTimeout(r, 1000));
          ctx.progress('sleeping', i, seconds);
          ctx.log(`slept ${i} of ${seconds} s`);
        }
        if (fail) {
          ctx.step('sleep');
          throw new Error('Failed on request.\nsecond line');
        }
        return { slept: seconds };
      },
    });
  }

  registerJobKind('prune', {
    label: 'Prune season items',
    params: noParams,
    needsModel: false,
    network: false,
    changesCatalog: true,
    async run(ctx) {
      const removed = await pruneSeasonItems(ctx.rt.db);
      ctx.log(`prune: removed ${removed.length} season items`);
      const target = await storedTarget(ctx.rt.db, 'ingest');
      const [{ n }] = (await ctx.rt.db.select({ n: count() }).from(film)) as [{ n: number }];
      const outside = Math.max(0, n - target);
      if (outside > 0) ctx.log(`prune: ${outside} stored films are beyond the ingest target of ${target}; npm run setup -- --prune removes them`);
      return { removedSeasonItems: removed.length, filmsOutsideTarget: outside };
    },
  });

  registerJobKind('series-refresh', {
    label: 'Refresh series',
    params: noParams,
    needsModel: false,
    network: true,
    changesCatalog: true,
    run: (ctx) =>
      withFreshCache(ctx, async (dir) => {
        ctx.step(SERIES_STEP);
        const r = await ingestSeries(ctx.rt.db, wikidata(dir), { target: await storedTarget(ctx.rt.db, SERIES_STEP), log: (l) => ctx.log(l) });
        return { series: r.series, pool: r.pool };
      }),
  });

  registerJobKind('facts-refresh', {
    label: 'Refresh film facts',
    params: noParams,
    needsModel: true,
    network: true,
    changesCatalog: true,
    run: (ctx) =>
      withFreshCache(ctx, async (dir) => {
        ctx.step(REFRESH_STEP);
        const r = await refreshFacts(ctx.rt.db, wikidata(dir), { log: (l) => ctx.log(l), between: () => ctx.yieldToLoop() });
        return { refreshed: r.updated, ...(await afterFacts(ctx)) };
      }),
  });

  registerJobKind('fresh-refresh', {
    label: 'Add fresh films',
    params: z.object({ day: z.iso.date().optional(), backupFirst }).strict(),
    needsModel: true,
    network: true,
    changesCatalog: true,
    run: (ctx, { day = requestDay() }) =>
      withFreshCache(ctx, async (dir) => {
        const wd = wikidata(dir);
        await checkFreshClosure(wd, day);
        // No `ctx.step`: a stopped run leaves its step `running`, and the next one resumes from its cursor.
        const r = await refreshFresh(ctx.rt.db, {
          day,
          wikidata: wd,
          views: articleViews(),
          wikipedia: wikipedia(),
          embedder: await yieldingEmbedder(ctx),
          chunk: LIVE_CHUNK,
          log: (l) => ctx.log(l),
          between: () => ctx.yieldToLoop(),
        });
        ctx.log(freshSummary(day, r));
        return r;
      }),
  });

  registerJobKind('new-releases-refresh', {
    label: 'Refresh new releases',
    params: z.object({ day: z.iso.date().optional(), force: z.boolean().default(false) }).strict(),
    needsModel: false,
    network: true,
    changesCatalog: false,
    // No `ctx.step`: a failed run leaves the record of the last good lists.
    async run(ctx, { day = requestDay(), force }) {
      const r = await refreshReleases(ctx.rt.db, {
        day,
        force,
        cacheDir: join(jobDeps.cacheRoot, 'new-releases'),
        fetch: jobDeps.fetch,
        log: (l) => ctx.log(l),
        between: () => ctx.yieldToLoop(),
      });
      ctx.log(releasesSummary(day, r));
      // The job that runs most often also keeps the age limits on a server that never restarts.
      await trySweepFilmImages(ctx.rt.db, (l) => ctx.log(l));
      return r;
    },
  });

  registerJobKind('tmdb-enrich', {
    label: 'Fetch TMDB display data',
    params: z.object({ limit: z.number().int().min(1).optional() }).strict(),
    needsModel: false,
    network: true,
    changesCatalog: false,
    async run(ctx, { limit }) {
      const env = loadEnv();
      const skipped = skipReason(env, jobDeps.tmdbLogo);
      if (skipped) {
        ctx.log(`SKIP: ${skipped}`);
        return { skipped };
      }
      return enrichTmdb(ctx.rt.db, tmdb(env.TMDB_API_TOKEN!), {
        limit,
        log: (l) => ctx.log(l),
        afterFilm: async (done, total) => {
          ctx.progress('films', done, total);
          await ctx.yieldToLoop();
        },
      });
    },
  });

  registerJobKind('tmdb-purge', {
    label: 'Delete TMDB display data',
    params: z.object({}).strict(),
    needsModel: false,
    network: false,
    changesCatalog: false,
    run: async (ctx) => ({ deleted: await purgeTmdb(ctx.rt.db, (l) => ctx.log(l)) }),
  });

  registerJobKind('grow', {
    label: 'Grow the film catalog',
    params: z.object({ n: z.number().int().min(1).max(2000), backupFirst }).strict(),
    needsModel: true,
    network: true,
    changesCatalog: true,
    async run(ctx, { n }) {
      const { db } = ctx.rt;
      const log = (l: string) => ctx.log(l);
      const target = (await storedTarget(db, 'ingest')) + n;
      ctx.step('ingest');
      const r = await ingest(db, cachedWikidata(), { target, log });
      ctx.step(PLOT_STEP);
      await fetchPlots(await plotTitles(db), wikipedia(), { log });
      return { target, films: r.films, ...(await afterFacts(ctx)) };
    },
  });

  registerJobKind('axes-recompute', {
    label: 'Recompute mood axes',
    params: noParams,
    needsModel: true,
    network: false,
    changesCatalog: true,
    async run(ctx) {
      const log = (l: string) => ctx.log(l);
      ctx.step('axes');
      const axes = await tagCatalog(ctx.rt.db, await ctx.rt.embedder(), { log });
      await ctx.yieldToLoop();
      ctx.step('derive');
      const d = await derive(ctx.rt.db, { log });
      return { tagged: axes.films, keptHaiku: axes.keptHaiku, centroids: d.centroids };
    },
  });

  registerJobKind('embed-pending', {
    label: 'Embed pending titles',
    params: noParams,
    needsModel: true,
    network: false,
    changesCatalog: true,
    async run(ctx) {
      const { db } = ctx.rt;
      const log = (l: string) => ctx.log(l);
      ctx.step('embed');
      const e = await embedFilms(db, await yieldingEmbedder(ctx), { log });
      ctx.step('axes');
      // New vectors get axes against the catalog quintiles and fits from the stored centroids, written
      // for those films only: the quintiles and fit percentiles shift with them, so nothing else is rewritten.
      const stale = await db.execute<{ id: string }>(sql`
        select e.film_id as id from film_embedding e left join film_mood m on m.film_id = e.film_id
        where m.film_id is null or m.text_hash is distinct from e.text_hash`);
      const ids = stale.rows.map((r) => r.id);
      const axes = await tagCatalog(db, await ctx.rt.embedder(), { log, ids });
      await deriveMoodFits(db, ids);
      return { embedded: e.embedded, tagged: axes.films };
    },
  });
}

