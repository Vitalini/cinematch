/**
 * Animated and anime films on top of the catalogue: the committed id list and the resumable
 * "add these ids" path. The pool query keeps the film class only, so these films never compete
 * for the ingest target; they are added by id.
 *
 *   npm run catalog:list                       # network: writes catalog/animated-films.json
 *   npm run catalog:add                        # network: adds the listed films to a built catalogue
 *   npm run catalog:add -- --ids Q171048,Q483815 --chunk 5
 *
 * `catalog:add` runs the full pipeline per chunk of 50 (facts, plot, text, vector, zero-shot tags
 * for the new films only), each chunk in one transaction with the cursor, then one `derive` over
 * the catalogue. A stopped run resumes at the next chunk; films already stored are left as they
 * are. The setup step `extra` adds the facts only and leaves the rest to the later steps.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { inArray } from 'drizzle-orm';
import { z } from 'zod';
import { isMain, runCli } from '../../cli.ts';
import { cacheDir } from '../cache-root.ts';
import { openDb, type Db } from '../../db/client.ts';
import { film } from '../../db/schema.ts';
import { fromRoot } from '../../paths.ts';
import { tagCatalog } from '../axes/zero-shot.ts';
import { derive } from '../derive.ts';
import { embedFilms } from '../embed/embed.ts';
import { getEmbedder, type Embedder } from '../embed/model.ts';
import { fmt, readStep, writeStep } from '../setup-state.ts';
import { createWikipediaClient, type WikipediaClient } from '../wikipedia/client.ts';
import { fetchPlots, PLOT_CACHE_DIR } from '../wikipedia/plot.ts';
import { buildText } from '../wikipedia/text.ts';
import { createWikidataClient, type Row, type WikidataClient } from './client.ts';
import { checkedClosure, detailRows, FIRST_YEAR, genreClosure, MAX_RUNTIME, MIN_RUNTIME, upsertFilms, yearWindows } from './ingest.ts';
import { ANIMATED_FILM_CLASSES, byQid, coreQuery, entryQuery, listQuery, parsePool, WD } from './queries.ts';
import { addGenres, addPeople } from './series.ts';

export const LIST_FILE = fromRoot('catalog', 'animated-films.json');
export const STEP = 'extra';
export const CHUNK = 50;
export const WIKIDATA_CACHE = cacheDir('wikidata');

/** The rule of the id list (the plan's KTD1); films typed `film` come through the pool query. */
export const LIST_RULE = {
  classes: ANIMATED_FILM_CLASSES,
  excludeClasses: [WD.film],
  minSitelinks: 20,
  years: [FIRST_YEAR, 2026],
  runtimeMin: [MIN_RUNTIME, MAX_RUNTIME],
  enwiki: true,
} as const;

const qid = z.string().regex(/^Q\d+$/);
export const listSchema = z
  .object({
    rule: z
      .object({
        classes: z.array(qid),
        excludeClasses: z.array(qid),
        minSitelinks: z.number().int(),
        years: z.tuple([z.number().int(), z.number().int()]),
        runtimeMin: z.tuple([z.number().int(), z.number().int()]),
        enwiki: z.literal(true),
      })
      .strict(),
    listedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    films: z.array(z.object({ id: qid, sitelinks: z.number().int(), class: z.enum(['animated', 'anime']) }).strict()),
  })
  .strict();
export type AnimatedList = z.infer<typeof listSchema>;
export type ListFilm = AnimatedList['films'][number];

/**
 * The listed films from the list query's rows: one entry per item (the shortest stated duration,
 * `anime` when typed anime film), kept from the sitelink floor and inside the runtime window,
 * sorted by numeric QID.
 */
export function buildList(rows: readonly Row[], rule: Pick<typeof LIST_RULE, 'minSitelinks' | 'runtimeMin'> = LIST_RULE): ListFilm[] {
  const byId = new Map<string, { sitelinks: number; dur: number; anime: boolean }>();
  for (const r of rows) {
    const dur = Math.round(Number(r.dur));
    const prev = byId.get(r.film!);
    byId.set(r.film!, { sitelinks: Number(r.sl), dur: Math.min(dur, prev?.dur ?? Infinity), anime: (prev?.anime ?? false) || r.cls === WD.animeFilm });
  }
  return [...byId]
    .filter(([, f]) => f.sitelinks >= rule.minSitelinks && f.dur >= rule.runtimeMin[0] && f.dur <= rule.runtimeMin[1])
    .sort(([a], [b]) => byQid(a, b))
    .map(([id, f]) => ({ id, sitelinks: f.sitelinks, class: f.anime ? 'anime' : 'animated' }));
}

/** Runs the list query by decade (counting queries only). */
export async function fetchList(client: WikidataClient, now: Date = new Date()): Promise<AnimatedList> {
  const rows: Row[] = [];
  for (const [from, to] of yearWindows(LIST_RULE.years[0], LIST_RULE.years[1] + 1, 10)) rows.push(...(await client.query(listQuery(LIST_RULE.classes, LIST_RULE.excludeClasses, from, to))));
  return { rule: { ...LIST_RULE, classes: [...LIST_RULE.classes], excludeClasses: [...LIST_RULE.excludeClasses], years: [...LIST_RULE.years], runtimeMin: [...LIST_RULE.runtimeMin] }, listedAt: now.toISOString().slice(0, 10), films: buildList(rows) };
}

/** One film per line, so a regeneration diffs by film. */
export const listJson = (l: AnimatedList) => `{"rule":${JSON.stringify(l.rule)},"listedAt":"${l.listedAt}","films":[\n${l.films.map((f) => JSON.stringify(f)).join(',\n')}\n]}\n`;

export function readList(file: string = LIST_FILE): AnimatedList | null {
  return existsSync(file) ? listSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) : null;
}

const idsHash = (ids: readonly string[]) => createHash('sha256').update(ids.join(',')).digest('hex').slice(0, 12);

/** The hash the `extra` step records for the committed list, or `none`; the step reruns when it changes. */
export function listHash(file: string = LIST_FILE): string {
  const listed = readList(file);
  return listed ? idsHash(listed.films.map((f) => f.id)) : 'none';
}

export interface AddOptions {
  /** `facts`: Wikidata facts, people and genre labels. `full`: also plot, text, vector and zero-shot tags per chunk, then one `derive`. */
  pipeline: 'facts' | 'full';
  wikidata: WikidataClient;
  /** Needed by `full`. */
  wikipedia?: WikipediaClient;
  /** Needed by `full`. */
  embedder?: Embedder;
  chunk?: number;
  /** The setup step that holds the cursor and names the log lines; `extra` by default. */
  step?: string;
  /** Runs in the transaction of each chunk, after its films are written. */
  onWritten?: (tx: Db, ids: readonly string[]) => Promise<void>;
  /** Runs after each committed chunk; a throw stops the run there. */
  between?: () => Promise<void>;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface AddResult {
  /** Films written by this run. */
  added: number;
  /** Listed films already stored: left as they are. */
  present: number;
  /** Listed films without an English article now: skipped. */
  noArticle: string[];
  /** Added films whose title is not an English label (the "mul" label or the article title). */
  noEnglishLabel: Array<{ id: string; title: string }>;
  /** The list position this run started at (0, or the cursor of a stopped run). */
  resumedAt: number;
  chunks: number;
  /** `derive` ran after the chunks (the full pipeline only). */
  derived: boolean;
}

/**
 * Adds the films of `ids` that are not stored yet, in chunks; each chunk is written in one
 * transaction together with the cursor in the step row (`extra` by default), so a stopped run resumes at the
 * next chunk and never writes a film twice. Stored films are never rewritten.
 */
export async function addFilms(db: Db, ids: readonly string[], opts: AddOptions): Promise<AddResult> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const size = opts.chunk ?? CHUNK;
  const step = opts.step ?? STEP;
  if (opts.pipeline === 'full' && (!opts.wikipedia || !opts.embedder)) throw new Error('the full pipeline needs a Wikipedia client and the embedder');
  const hash = idsHash(ids);
  const row = await readStep(db, step);
  const cursor = row?.cursor as { done?: number; ids?: string } | null;
  // A stopped run of the same list resumes; a finished one starts over and finds every film stored.
  const stopped = row != null && row.status !== 'done';
  const resumedAt = stopped && cursor?.ids === hash ? Math.min(cursor.done ?? 0, ids.length) : 0;
  const result: AddResult = { added: 0, present: 0, noArticle: [], noEnglishLabel: [], resumedAt, chunks: 0, derived: false };
  const counts = () => ({ list: hash, listed: ids.length, added: result.added, present: result.present, no_article: result.noArticle.length, no_english_label: result.noEnglishLabel.length });
  if (resumedAt > 0) log(`${step}: resuming at ${resumedAt}/${ids.length}`);
  const started = Date.now();
  let closure: Awaited<ReturnType<typeof genreClosure>> | null = null;
  const catalogVersion = `wd-${now().toISOString().slice(0, 10)}`;

  for (let i = resumedAt; i < ids.length; i += size) {
    const part = ids.slice(i, i + size);
    const stored = new Set((await db.select({ id: film.id }).from(film).where(inArray(film.id, [...part]))).map((r) => r.id));
    const todo = part.filter((id) => !stored.has(id));
    result.present += stored.size;
    let rows: Awaited<ReturnType<typeof detailRows>> = [];
    if (todo.length > 0) {
      closure ??= await genreClosure(opts.wikidata);
      const entries = parsePool(await opts.wikidata.query(entryQuery(todo)));
      const found = new Set(entries.map((e) => e.id));
      result.noArticle.push(...todo.filter((id) => !found.has(id)));
      rows = (await detailRows(opts.wikidata, entries, closure, now(), catalogVersion)).map((r) => ({ ...r, runtimeMin: Number.isFinite(r.runtimeMin) ? r.runtimeMin : null }));
      // The same core query detailRows sent, so a cached client answers it without a request.
      const english = new Set((await opts.wikidata.query(coreQuery(entries.map((e) => e.id)))).filter((r) => r.labelEn).map((r) => r.film!));
      for (const r of rows.filter((r) => !english.has(r.id))) {
        result.noEnglishLabel.push({ id: r.id, title: r.title });
        log(`${step}: no English label: ${r.id} ${r.title}`);
      }
      // The text step reads plot sections from the cache only.
      if (opts.pipeline === 'full') await fetchPlots(rows.flatMap((r) => (r.enwikiTitle ? [r.enwikiTitle] : [])), opts.wikipedia!);
    }
    const done = Math.min(i + size, ids.length);
    await db.transaction(async (t) => {
      const tx = t as unknown as Db;
      if (rows.length > 0) {
        await upsertFilms(tx, rows);
        await addPeople(tx, opts.wikidata, rows);
        await addGenres(tx, opts.wikidata, rows, closure!);
        if (opts.pipeline === 'full') {
          const written = rows.map((r) => r.id);
          await buildText(tx, opts.wikipedia!, { ids: written });
          await embedFilms(tx, opts.embedder!, { ids: written });
          await tagCatalog(tx, opts.embedder!, { ids: written });
        }
        await opts.onWritten?.(tx, rows.map((r) => r.id));
      }
      result.added += rows.length;
      await writeStep(tx, step, 'running', { cursor: { done, ids: hash }, counts: counts() });
    });
    result.chunks++;
    log(`${step}: ${done}/${ids.length} listed films, ${result.added} added, ${result.present} already stored, ${fmt((Date.now() - started) / 1000)}`);
    await opts.between?.();
  }
  // A run after a stopped one derives too, whatever its list: the stopped run may have written films and stopped before this.
  if (opts.pipeline === 'full' && (result.added > 0 || stopped)) {
    await derive(db, { log });
    result.derived = true;
  }
  await writeStep(db, step, 'done', { cursor: { done: ids.length, ids: hash }, counts: counts() });
  if (result.noArticle.length) log(`${step}: no English article, skipped: ${result.noArticle.join(', ')}`);
  return result;
}

async function list(): Promise<void> {
  const before = readList();
  // Validated before the committed list is replaced, so a bad answer never reaches the file `readList` parses.
  const fresh = listSchema.parse(await fetchList(createWikidataClient({ cacheDir: null })));
  mkdirSync(dirname(LIST_FILE), { recursive: true });
  writeFileSync(LIST_FILE, listJson(fresh));
  const ids = new Set(fresh.films.map((f) => f.id));
  const old = new Set(before?.films.map((f) => f.id) ?? []);
  const added = [...ids].filter((id) => !old.has(id));
  const removed = [...old].filter((id) => !ids.has(id));
  console.log(`catalog:list: ${fresh.films.length} films (${fresh.films.filter((f) => f.class === 'anime').length} anime) -> catalog/animated-films.json`);
  if (before) console.log(`against the previous list: +${added.length} ${added.join(' ')}; -${removed.length} ${removed.join(' ')}`);
}

async function add(values: { dir?: string; ids?: string; chunk?: string }): Promise<void> {
  const listed = readList();
  if (!listed) throw new Error('catalog/animated-films.json is missing: run npm run catalog:list');
  const ids = values.ids ? values.ids.split(',').map((s) => s.trim()) : listed.films.map((f) => f.id);
  for (const id of ids) qid.parse(id);
  const chunk = values.chunk ? Number(values.chunk) : CHUNK;
  if (!Number.isInteger(chunk) || chunk <= 0) throw new Error('--chunk takes a positive integer');
  const { db, close } = await openDb(values.dir ? `pglite:${values.dir}` : undefined);
  try {
    const wikidata = createWikidataClient({ cacheDir: WIKIDATA_CACHE });
    await checkedClosure(wikidata);
    const wikipedia = createWikipediaClient({ cacheDir: cacheDir('wikipedia'), plotCacheDir: PLOT_CACHE_DIR });
    const r = await addFilms(db, ids, { pipeline: 'full', wikidata, wikipedia, embedder: await getEmbedder(), chunk, log: (l) => console.log(l) });
    console.log(
      `catalog:add: ${r.added} films added, ${r.present} already stored, ${r.noArticle.length} without an English article, ${r.noEnglishLabel.length} without an English label; ` +
        `${r.chunks} chunks from ${r.resumedAt}; ${wikidata.stats.requests} Wikidata and ${wikipedia.stats.requests} Wikipedia requests`,
    );
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { dir: { type: 'string' }, ids: { type: 'string' }, chunk: { type: 'string' } } });
    if (positionals[0] === 'list') return list();
    if (positionals[0] === 'add') return add(values);
    throw new Error('usage: extra.ts list | add [--dir <folder>] [--ids Q1,Q2] [--chunk <n>]');
  });
}
