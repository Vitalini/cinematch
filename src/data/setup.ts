import { parseArgs } from 'node:util';
import { isMain, runCli } from '../cli.ts';
import { openDb, type Db } from '../db/client.ts';
import { applyTags, fileHash, parseTagFile, readTagFile, STEP as TAGS_STEP } from './axes/tagfile.ts';
import { tagCatalog } from './axes/zero-shot.ts';
import { derive } from './derive.ts';
import { embedFilms } from './embed/embed.ts';
import { fetchModel, getEmbedder } from './embed/model.ts';
import { fixtureFetchFromEnv } from './fixture-fetch.ts';
import { refreshReleases, releasesSummary } from './releases/refresh.ts';
import { STEP as RELEASES_STEP } from './releases/window.ts';
import { fmt, readStep, writeStep } from './setup-state.ts';
import { cacheDir } from './cache-root.ts';
import { storeAltTitles, STEP as ALT_TITLES_STEP } from './wikidata/alt-titles.ts';
import { createWikidataClient } from './wikidata/client.ts';
import { addFilms, listHash, readList, STEP as EXTRA_STEP, WIKIDATA_CACHE } from './wikidata/extra.ts';
import { checkedClosure, ingest } from './wikidata/ingest.ts';
import { STEP as KINDS_STEP, storeKinds } from './wikidata/kinds.ts';
import { STEP as ORIGIN_STEP, storeOrigins } from './wikidata/origin.ts';
import { recomputeGenres, STEP as GENRES_STEP } from './wikidata/recompute.ts';
import { ingestSeries, SERIES_STEP } from './wikidata/series.ts';
import { createWikipediaClient, type ApiOptions } from './wikipedia/client.ts';
import { fetchPlots, plotClient, plotTitles, PLOT_CACHE_DIR, STEP as PLOT_STEP } from './wikipedia/plot.ts';
import { buildText } from './wikipedia/text.ts';

export const DEFAULT_TARGET = 12_000;

interface StepContext {
  db: Db;
  target: number;
  log: (line: string) => void;
  /** Lets the `axes` step replace Haiku tags with zero-shot ones. */
  overwriteHaiku: boolean;
  /** Lets the `axes` step replace rows from the tag file with zero-shot ones. */
  overwriteTags: boolean;
  /** Skips the `tags` step: every film keeps its zero-shot tags. */
  noTags: boolean;
  /** Lets the `ingest` step remove stored films outside its selection. */
  prune: boolean;
  /** Makes the `axes` step tag only films without tags. */
  untaggedOnly: boolean;
}

interface Step {
  name: string;
  /** Data steps run on the output of the data steps before them. */
  data: boolean;
  run(ctx: StepContext): Promise<string>;
}

/** Setup steps in run order. */
export const STEPS: Step[] = [
  {
    name: 'model:fetch',
    data: false,
    async run({ db }) {
      const r = await fetchModel();
      await writeStep(db, 'model:fetch', 'done', { counts: { model: r.model, dim: r.dim } });
      return `${r.model}, ${r.dim} dimensions`;
    },
  },
  {
    name: 'ingest',
    data: true,
    async run({ db, target, log, prune }) {
      const client = createWikidataClient({ cacheDir: WIKIDATA_CACHE });
      await checkedClosure(client);
      const r = await ingest(db, client, { target, log, prune });
      return `${r.films} films (pool ${r.pool}), ${client.stats.requests} requests, ${client.stats.cacheHits} cached`;
    },
  },
  {
    // The committed id list of animated and anime films, facts only; the later steps do the rest.
    name: EXTRA_STEP,
    data: true,
    async run({ db, log }) {
      const listed = readList();
      if (!listed) {
        await writeStep(db, EXTRA_STEP, 'done', { counts: { list: 'none' } });
        return 'no list file: nothing to add';
      }
      const client = createWikidataClient({ cacheDir: WIKIDATA_CACHE });
      await checkedClosure(client);
      const r = await addFilms(db, listed.films.map((f) => f.id), { pipeline: 'facts', wikidata: client, log });
      return `${r.added} films added, ${r.present} already stored, ${r.noArticle.length} without an English article, ${client.stats.requests} requests, ${client.stats.cacheHits} cached`;
    },
  },
  {
    // Original titles and original-language labels of the films that have none stored yet; search does not read them.
    name: ALT_TITLES_STEP,
    data: true,
    async run({ db, log }) {
      const client = createWikidataClient({ cacheDir: WIKIDATA_CACHE });
      const r = await storeAltTitles(db, client, { log });
      return `${r.films} films, ${r.withKeys} with alternate keys (${r.keys} keys), ${client.stats.requests} requests, ${client.stats.cacheHits} cached`;
    },
  },
  {
    // Genre buckets and primary genre of the animated and listed films from their stored genre ids;
    // before the tagger and derive, which read the buckets.
    name: GENRES_STEP,
    data: true,
    async run({ db }) {
      const client = createWikidataClient({ cacheDir: WIKIDATA_CACHE });
      await checkedClosure(client);
      const r = await recomputeGenres(db, client, { listed: readList()?.films.map((f) => f.id) });
      return (
        `${r.films} films in scope, ${r.changed} changed; primary genre changed for ${r.primaryFromAnimation} films from animation and ${r.primaryFromOther} others; ` +
        `${r.animatedClass} typed animated or anime film; ${r.movedGenres == null ? 'genre tree saved' : `${r.movedGenres} genres moved since the saved tree`}; ` +
        `${r.canonSeries} studio-canon series cleared, ${r.realSeries} of them with a real series kept; ${client.stats.requests} requests, ${client.stats.cacheHits} cached`
      );
    },
  },
  {
    name: 'plot',
    data: true,
    async run({ db, log }) {
      const client = plotClient();
      const r = await fetchPlots(await plotTitles(db), client, { log });
      await writeStep(db, PLOT_STEP, 'done', { counts: { films: r.films, with_plot: r.withPlot, requests: r.requests, cached: client.stats.cacheHits, seconds: Math.round(r.seconds) } });
      return `${r.films} films, ${r.withPlot} with a plot section, ${r.requests} requests, ${client.stats.cacheHits} cached`;
    },
  },
  {
    name: 'text',
    data: true,
    async run({ db, log }) {
      // The plot step's folder by name, so the text step cannot silently miss the plots it fetched.
      const client = createWikipediaClient({ cacheDir: cacheDir('wikipedia'), plotCacheDir: PLOT_CACHE_DIR });
      const r = await buildText(db, client, { log });
      return `${r.films} films, ${r.full} full (${((100 * r.full) / Math.max(r.films, 1)).toFixed(1)}%), ${client.stats.requests} requests, ${client.stats.cacheHits} cached`;
    },
  },
  {
    name: 'embed',
    data: true,
    async run({ db, log }) {
      const r = await embedFilms(db, await getEmbedder(), { log });
      return `${r.embedded} embedded, ${r.skipped} unchanged, ${r.rate.toFixed(1)}/s`;
    },
  },
  {
    name: 'axes',
    data: true,
    async run({ db, log, overwriteHaiku, overwriteTags, untaggedOnly }) {
      const r = await tagCatalog(db, await getEmbedder(), { log, overwriteHaiku, overwriteTags, untaggedOnly });
      return `${r.films} films tagged`;
    },
  },
  {
    // The committed tag file over the zero-shot rows; films without a row keep theirs.
    name: TAGS_STEP,
    data: true,
    async run({ db, noTags }) {
      const text = readTagFile();
      if (noTags || text == null) {
        await writeStep(db, TAGS_STEP, 'done', { counts: { file: 'none', applied: 0 } });
        return noTags ? 'skipped (--no-tags): every film keeps its zero-shot tags' : 'no tag file: every film keeps its zero-shot tags';
      }
      const r = await applyTags(db, parseTagFile(text));
      await writeStep(db, TAGS_STEP, 'done', { counts: { file: fileHash(text), applied: r.applied, without_row: r.withoutRow, not_in_catalog: r.notInCatalog } });
      return `${r.applied} rows applied, ${r.withoutRow} catalogue films without a row (zero-shot kept), ${r.notInCatalog} rows for films not in the catalogue`;
    },
  },
  {
    name: 'derive',
    data: true,
    async run({ db, log }) {
      const r = await derive(db, { log });
      return `${r.films} films, ${r.centroids} mood centroids`;
    },
  },
  {
    // It reads only the film ids, and no film step reads what it writes.
    name: SERIES_STEP,
    data: true,
    async run({ db, target, log }) {
      const client = createWikidataClient({ cacheDir: WIKIDATA_CACHE });
      const r = await ingestSeries(db, client, { target, log });
      const c = r.counts;
      const pct = (k: string) => `${((100 * Number(c[k])) / Math.max(r.series, 1)).toFixed(1)}%`;
      return (
        `${r.series} series (pool ${r.pool}); episodes ${pct('with_episodes')}, seasons ${pct('with_seasons')}, ` +
        `episode runtime ${pct('with_episode_runtime')}, cast ${pct('with_cast')}, genres ${pct('with_genre_bucket')}; ` +
        `${c.untyped_above_min_sitelinks} untyped items above ${c.min_sitelinks} sitelinks; ` +
        `${client.stats.requests} requests, ${client.stats.cacheHits} cached`
      );
    },
  },
  {
    // Countries and languages of the films stored before the imports filled them; no other step reads them.
    name: ORIGIN_STEP,
    data: true,
    async run({ db, log }) {
      const client = createWikidataClient({ cacheDir: WIKIDATA_CACHE });
      const r = await storeOrigins(db, client, { log });
      const pct = (n: number) => `${n} (${((100 * n) / Math.max(r.films, 1)).toFixed(1)}%)`;
      return `${r.asked} films asked; of ${r.films}, ${pct(r.with_country)} have a country and ${pct(r.with_language)} a language; ${client.stats.requests} requests, ${client.stats.cacheHits} cached`;
    },
  },
  {
    // The kinds of the films stored before the imports filled them; only a genre left out reads them.
    name: KINDS_STEP,
    data: true,
    async run({ db, log }) {
      const client = createWikidataClient({ cacheDir: WIKIDATA_CACHE });
      const r = await storeKinds(db, client, { log });
      return (
        `${r.asked} films asked; ${r.wider} of ${r.films} have a kind that their genres lack ` +
        `(animation ${r.added_animation}, romance ${r.added_romance}, horror ${r.added_horror}, comedy ${r.added_comedy}); ${client.stats.requests} requests, ${client.stats.cacheHits} cached`
      );
    },
  },
];

export function selectSteps(opts: { only?: string; from?: string }): Step[] {
  const names = STEPS.map((s) => s.name);
  for (const n of [opts.only, opts.from]) {
    if (n && !names.includes(n)) throw new Error(`Unknown step "${n}". Steps: ${names.join(', ')}`);
  }
  if (opts.only) return STEPS.filter((s) => s.name === opts.only);
  if (opts.from) return STEPS.slice(names.indexOf(opts.from));
  return STEPS;
}

type StepRow = Awaited<ReturnType<typeof readStep>>;

/** What the `tags` step would apply now: the tag file's hash, or `none`. */
function currentTagFile(): string {
  const text = readTagFile();
  return text == null ? 'none' : fileHash(text);
}

/**
 * A finished step is skipped unless the ingest target, the tag file or the id list changed, or an
 * earlier data step finished after it (its input is newer than its output).
 */
export function isFresh(step: Step, row: StepRow, earlier: StepRow[], target: number, tagFile: string = currentTagFile(), list: string = listHash()): boolean {
  if (row?.status !== 'done') return false;
  const counts = row.counts as Record<string, unknown> | null;
  if ((step.name === 'ingest' || step.name === SERIES_STEP) && counts?.target !== target) return false;
  if (step.name === TAGS_STEP && counts?.file !== tagFile) return false;
  if (step.name === EXTRA_STEP && counts?.list !== list) return false;
  if (!step.data) return true;
  return earlier.every((e) => e == null || e.updatedAt <= row.updatedAt);
}

/** Fills the lists of new releases. They are no part of the catalogue, so a failure is one line and not an error. */
async function fillReleases(db: Db, force: boolean, net: Pick<ApiOptions, 'fetch' | 'sleep'>): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  try {
    console.log(releasesSummary(day, await refreshReleases(db, { day, force, cacheDir: cacheDir('new-releases'), ...net })));
  } catch (err) {
    console.log(`${RELEASES_STEP}: not refreshed (${(err as Error).message}); run npm run releases:refresh later`);
  }
}

export async function setup(args: string[], net: Pick<ApiOptions, 'fetch' | 'sleep'> = {}): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      limit: { type: 'string' },
      target: { type: 'string' },
      only: { type: 'string' },
      from: { type: 'string' },
      status: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      'overwrite-haiku': { type: 'boolean', default: false },
      'overwrite-tags': { type: 'boolean', default: false },
      'no-tags': { type: 'boolean', default: false },
      prune: { type: 'boolean', default: false },
      'untagged-only': { type: 'boolean', default: false },
    },
  });
  const target = Number(values.limit ?? values.target ?? DEFAULT_TARGET);
  if (!Number.isInteger(target) || target <= 0) throw new Error('--limit and --target take a positive integer');

  const { db, close } = await openDb();
  try {
    if (values.status) {
      for (const s of STEPS) {
        const row = await readStep(db, s.name);
        console.log(`${s.name}: ${row?.status ?? 'pending'}${row?.counts ? ' ' + JSON.stringify(row.counts) : ''}`);
      }
      return;
    }
    const selected = new Set(selectSteps(values));
    const started = Date.now();
    const earlierData: StepRow[] = [];
    for (const step of STEPS) {
      const row = await readStep(db, step.name);
      if (selected.has(step)) {
        if (!values.force && isFresh(step, row, earlierData, target)) {
          console.log(`${step.name}: done, skipped (use --force to rerun)`);
        } else {
          const t0 = Date.now();
          try {
            const summary = await step.run({
              db,
              target,
              log: (l) => console.log(l),
              overwriteHaiku: values['overwrite-haiku'],
              overwriteTags: values['overwrite-tags'],
              noTags: values['no-tags'],
              prune: values.prune,
              untaggedOnly: values['untagged-only'],
            });
            console.log(`${step.name}: done in ${fmt((Date.now() - t0) / 1000)}, ${summary}`);
          } catch (err) {
            await writeStep(db, step.name, 'failed');
            throw err;
          }
        }
      }
      if (step.data) earlierData.push(await readStep(db, step.name));
    }
    if (!values.only) await fillReleases(db, values.force, net);
    console.log(`setup: total ${fmt((Date.now() - started) / 1000)}`);
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(() => setup(process.argv.slice(2), { fetch: fixtureFetchFromEnv() }));
