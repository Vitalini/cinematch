/**
 * `npm run tags:export -- --dir <catalogue copy> --out data/plan-b/tagging --model <tagger model id>`
 *
 * Writes one tagging run folder: `films.jsonl` (the tagger input of every catalogue film and of the
 * fixture films the catalogue lacks; no rating, no sitelinks, no stored axes), `anchors.json`,
 * `plan.json` (batch -> ids), `rubric.sha` and `check-facts.json` (hidden ratings and genres for the
 * checker; the tagger never reads it). It refuses an existing folder.
 *
 * Batches: the fixture films first, then every other film except the anchors, shuffled with seed 42;
 * 38 films plus 2 anchors per batch, shuffled inside the batch. The 40 anchors are drawn with seed 41,
 * 8 per sitelinks quintile, from films with full text that are not fixture, rubric-anchor or
 * smoke-alarm films, and cycle in that order with a period of 20 batches.
 *
 * `npm run tags:export -- --full-plot --only-unknown --dir <catalogue copy> --second <second tagger folder>
 *   [--run data/plan-b/tagging] [--out data/plan-b/tagging-retry]`
 *
 * The plot-only retry (`retry.ts`): every film whose accepted row in `--run` has `known` 0, with the
 * whole plot section of its article, into a new run folder with the batches of the first run.
 *
 * `npm run tags:export -- --untagged --dir <catalogue copy> --model <tagger model id> [--out data/fresh/tagging]`
 *
 * The films without a row in `catalog/film-tags.jsonl`, with up to 40 anchors from committed rows (`untagged.ts`).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../../../cli.ts';
import { openDb, type Db } from '../../../db/client.ts';
import { fixtureText, readFixture, type FixtureFilm } from '../../../db/load-fixture.ts';
import { shuffle } from '../../../eval/prng.ts';
import { minAgeFor } from '../../film-facts.ts';
import { byQid } from '../../wikidata/queries.ts';
import { plotClient } from '../../wikipedia/plot.ts';
import { wordCount } from '../../wikipedia/text.ts';
import type { INPUT_CODES } from '../tagfile.ts';
import type { CheckFacts } from './check.ts';
import { matchListed, RUBRIC_FILE, rubricAnchors, SMOKE_ALARM } from './lists.ts';

export const DEFAULT_RUN = join('data', 'plan-b', 'tagging');
export const DEFAULT_RETRY = join('data', 'plan-b', 'tagging-retry');
export const DEFAULT_UNTAGGED = join('data', 'fresh', 'tagging');
export const BATCH_FILMS = 38;
export const ANCHOR_COUNT = 40;
export const ANCHORS_PER_BATCH = 2;
export const QUINTILES = 5;
export const SEED_ANCHORS = 41;
export const SEED_ORDER = 42;

/** The tagger's input for one film. */
export interface TagInput {
  id: string;
  in: (typeof INPUT_CODES)[number];
  title: string;
  year: number | null;
  runtime: number | null;
  directors: string[];
  genres: string[];
  text: string;
}

export interface RunBatch {
  n: number;
  ids: string[];
  anchors: string[];
}

export interface RunPlan {
  rubric: string;
  model: string;
  batches: RunBatch[];
  /** Set on a plot-only retry folder: the run it retries and the seed of its batch order. */
  retry?: { of: string; seed: number };
  /** Set on a run of the films without a committed row; its anchors are films with one. */
  untagged?: true;
  /** Set by `tags:part --mark`: the batches are delivered in parts (`delivery.ts`). */
  delivery?: 'parts';
}

export const runPaths = (dir: string) => ({
  films: join(dir, 'films.jsonl'),
  anchors: join(dir, 'anchors.json'),
  plan: join(dir, 'plan.json'),
  rubric: join(dir, 'rubric.sha'),
  facts: join(dir, 'check-facts.json'),
  journal: join(dir, 'journal.jsonl'),
  pooled: join(dir, 'pooled-check.json'),
  claims: join(dir, 'claims'),
  claim: (n: number) => join(dir, 'claims', `${n}.json`),
  out: (n: number) => join(dir, 'batches', `${n}.out.txt`),
  tags: (n: number) => join(dir, 'batches', `${n}.tags.jsonl`),
  /** Outputs, rows and claims of reopened and released batches; no command reads them. */
  discarded: join(dir, 'discarded'),
});

/** The first 12 hex digits of the SHA-256 of the rubric file. */
export const rubricSha = (text: string = readFileSync(RUBRIC_FILE, 'utf8')) => createHash('sha256').update(text).digest('hex').slice(0, 12);

export interface Run {
  dir: string;
  plan: RunPlan;
  films: Map<string, TagInput>;
  facts: Record<string, CheckFacts>;
}

/** Words of a film's tagger input as `tags:next` prints it: title, directors, genres and text. */
export const inputWords = (f: TagInput) => wordCount([f.title, ...f.directors, ...f.genres, f.text].join(' '));

export function readRun(dir: string): Run {
  const p = runPaths(dir);
  if (!existsSync(p.plan)) throw new Error(`${dir} is not a tagging run folder (no plan.json); run tags:export first`);
  const films = readFileSync(p.films, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as TagInput);
  return { dir, plan: JSON.parse(readFileSync(p.plan, 'utf8')) as RunPlan, films: new Map(films.map((f) => [f.id, f])), facts: JSON.parse(readFileSync(p.facts, 'utf8')) as Record<string, CheckFacts> };
}

/** A plot-only retry folder; refuses a folder that `tags:export --full-plot` did not write. */
export function readRetry(dir: string): Run {
  const run = readRun(dir);
  if (!run.plan.retry) throw new Error(`${dir} is not a plot-only retry folder (tags:export --full-plot)`);
  return run;
}

interface CatalogueFilm {
  id: string;
  title: string;
  year: number | null;
  runtime: number | null;
  genres: string[];
  directors: string[];
  text: string | null;
  full: boolean;
  sitelinks: number;
  rating: number | null;
  /** For the model text of the retry: the article, the description and the genre labels. */
  enwikiTitle: string | null;
  description: string | null;
  genreLabels: string[];
}

export async function readCatalogue(db: Db): Promise<CatalogueFilm[]> {
  const res = await db.execute<{
    id: string;
    title: string;
    year: number | null;
    runtime_min: number | null;
    genre_buckets: string[];
    directors: string[] | null;
    text_en: string | null;
    text_quality: string | null;
    sitelinks: number;
    min_age: number | null;
    enwiki_title: string | null;
    description: string | null;
    genre_labels: string[] | null;
  }>(sql`
    select f.id, f.title, f.year, f.runtime_min, f.genre_buckets, f.sitelinks, f.min_age, f.enwiki_title, f.description, t.text_en, t.text_quality,
      (select array_agg(p.name order by d.ord) from unnest(f.director_qids) with ordinality d(qid, ord) join person p on p.id = d.qid) as directors,
      (select array_agg(g.label order by q.ord) from unnest(f.genre_qids) with ordinality q(qid, ord) join genre g on g.id = q.qid) as genre_labels
    from film f left join film_text t on t.film_id = f.id`);
  return res.rows
    .map((r) => ({
      id: r.id,
      title: r.title,
      year: r.year,
      runtime: r.runtime_min,
      genres: r.genre_buckets,
      directors: r.directors ?? [],
      text: r.text_en,
      full: r.text_quality === 'full',
      sitelinks: r.sitelinks,
      rating: r.min_age,
      enwikiTitle: r.enwiki_title,
      description: r.description,
      genreLabels: r.genre_labels ?? [],
    }))
    .sort((a, b) => byQid(a.id, b.id));
}

/** The tagger's input for a catalogue film, with its stored text. */
export const inputOf = (f: CatalogueFilm): TagInput => ({ id: f.id, in: 'p250', title: f.title, year: f.year, runtime: f.runtime, directors: f.directors, genres: f.genres, text: f.text ?? '' });

export const factsOf = (films: readonly CatalogueFilm[]): Record<string, CheckFacts> => Object.fromEntries(films.map((f) => [f.id, { rating: f.rating, genres: f.genres }]));

/** 8 anchors per sitelinks quintile of the catalogue, in a seed-41 order. */
export function drawAnchors(films: readonly CatalogueFilm[], excluded: ReadonlySet<string>, count = ANCHOR_COUNT): string[] {
  if (count % QUINTILES !== 0) throw new Error(`the anchor count ${count} is not a multiple of ${QUINTILES}`);
  if (count === 0) return [];
  const ranked = [...films].sort((a, b) => a.sitelinks - b.sitelinks || byQid(a.id, b.id));
  const quintile = new Map(ranked.map((f, k) => [f.id, Math.floor((QUINTILES * k) / ranked.length)]));
  const perQuintile = count / QUINTILES;
  const taken = new Array<number>(QUINTILES).fill(0);
  const out: string[] = [];
  for (const f of shuffle(films.filter((x) => x.full && !excluded.has(x.id)), SEED_ANCHORS)) {
    const q = quintile.get(f.id)!;
    if (taken[q]! === perQuintile) continue;
    taken[q]!++;
    out.push(f.id);
    if (out.length === count) break;
  }
  if (out.length < count) throw new Error(`only ${out.length} anchor films can be drawn, ${count} needed`);
  return out;
}

/** Fixture films first, then the rest shuffled with seed 42; anchors cycle through the batches. */
export function planBatches(fixtureIds: readonly string[], otherIds: readonly string[], anchors: readonly string[], batchFilms = BATCH_FILMS): RunBatch[] {
  const queue = [...fixtureIds, ...shuffle([...otherIds].sort(byQid), SEED_ORDER)];
  const perBatch = anchors.length === 0 ? 0 : ANCHORS_PER_BATCH;
  const out: RunBatch[] = [];
  for (let k = 0; k < queue.length; k += batchFilms) {
    const n = out.length + 1;
    const own = Array.from({ length: perBatch }, (_, j) => anchors[((n - 1) * perBatch + j) % anchors.length]!);
    out.push({ n, ids: shuffle([...queue.slice(k, k + batchFilms), ...own], SEED_ORDER * 1000 + n), anchors: own });
  }
  return out;
}

export interface ExportResult {
  films: number;
  fromFixture: number;
  anchors: number;
  batches: number;
}

export async function exportRun(
  db: Db,
  out: string,
  opts: { model: string; batchFilms?: number; anchorCount?: number; fixture?: FixtureFilm[] },
): Promise<ExportResult> {
  if (existsSync(out)) throw new Error(`${out} exists; a tagging run is exported once, into a new folder`);
  const catalogue = await readCatalogue(db);
  const fixture = opts.fixture ?? readFixture();
  const inCatalogue = new Set(catalogue.map((f) => f.id));
  const fixtureIds = new Set(fixture.map((f) => f.id));
  const rubric = readFileSync(RUBRIC_FILE, 'utf8');
  const excluded = new Set([
    ...fixtureIds,
    ...matchListed(catalogue, SMOKE_ALARM),
    ...matchListed(catalogue, rubricAnchors(rubric).map((a) => [a.title, a.year] as const)),
  ]);
  const anchors = drawAnchors(catalogue, excluded, opts.anchorCount ?? ANCHOR_COUNT);
  const anchorSet = new Set(anchors);

  const inputs: TagInput[] = catalogue.map(inputOf);
  const facts = factsOf(catalogue);
  const extra = fixture.filter((f) => !inCatalogue.has(f.id));
  for (const f of extra) {
    inputs.push({ id: f.id, in: 'fx', title: f.title, year: f.year, runtime: f.runtime_min, directors: f.directors, genres: f.genre_buckets, text: fixtureText(f) });
    facts[f.id] = { rating: minAgeFor(f.mpa_rating), genres: f.genre_buckets };
  }
  inputs.sort((a, b) => byQid(a.id, b.id));

  const fixtureOrder = [...fixtureIds].sort(byQid);
  const others = inputs.map((f) => f.id).filter((id) => !fixtureIds.has(id) && !anchorSet.has(id));
  const plan: RunPlan = { rubric: rubricSha(rubric), model: opts.model, batches: planBatches(fixtureOrder, others, anchors, opts.batchFilms ?? BATCH_FILMS) };
  writeRunFolder(out, inputs, anchors, plan, facts);
  return { films: inputs.length, fromFixture: extra.length, anchors: anchors.length, batches: plan.batches.length };
}

/** Writes a new run folder; refuses anchors that the run's batches cannot hold. */
export function writeRunFolder(out: string, inputs: readonly TagInput[], anchors: readonly string[], plan: RunPlan, facts: Record<string, CheckFacts>): void {
  const held = new Set(plan.batches.flatMap((b) => b.anchors));
  if (!anchors.every((id) => held.has(id))) {
    throw new Error(`${anchors.length} anchors need ${anchors.length / ANCHORS_PER_BATCH} batches and this run has ${plan.batches.length}; use fewer anchors`);
  }
  const p = runPaths(out);
  mkdirSync(join(out, 'batches'), { recursive: true });
  mkdirSync(p.claims);
  writeFileSync(p.films, inputs.map((f) => JSON.stringify(f)).join('\n') + '\n');
  writeFileSync(p.anchors, JSON.stringify(anchors, null, 1) + '\n');
  writeFileSync(p.plan, JSON.stringify(plan, null, 1) + '\n');
  writeFileSync(p.rubric, plan.rubric + '\n');
  writeFileSync(p.facts, JSON.stringify(facts) + '\n');
  writeFileSync(p.journal, '');
}

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      out: { type: 'string' },
      model: { type: 'string' },
      'batch-size': { type: 'string' },
      anchors: { type: 'string' },
      'full-plot': { type: 'boolean', default: false },
      'only-unknown': { type: 'boolean', default: false },
      run: { type: 'string', default: DEFAULT_RUN },
      second: { type: 'string' },
      untagged: { type: 'boolean', default: false },
    },
  });
  const retry = values['full-plot'] || values['only-unknown'];
  if (retry && !(values.dir && values['full-plot'] && values['only-unknown'] && values.second)) {
    throw new Error('usage: tags:export -- --full-plot --only-unknown --dir <catalogue copy> --second <second tagger folder> [--run <run folder>] [--out <retry folder>] [--model <tagger model id>]');
  }
  if (values.untagged && (retry || !values.dir || !values.model || values['batch-size'] || values.anchors)) {
    throw new Error('usage: tags:export -- --untagged --dir <catalogue copy> --model <tagger model id> [--out <run folder>]');
  }
  if (!retry && !(values.dir && values.model)) throw new Error('usage: tags:export -- --dir <catalogue copy> --model <tagger model id> [--out <run folder>] [--batch-size 38] [--anchors 40]');
  const out = values.out ?? (retry ? DEFAULT_RETRY : values.untagged ? DEFAULT_UNTAGGED : DEFAULT_RUN);
  const anchorCount = values.anchors ? Number(values.anchors) : undefined;
  const { db, close } = await openDb(`pglite:${values.dir}`);
  try {
    if (retry) {
      // Loaded here: the retry reads accepted rows through modules that import this one.
      const { exportRetry, retryLines } = await import('./retry.ts');
      const r = await exportRetry(db, out, { from: readRun(values.run), client: plotClient(), secondDir: values.second!, model: values.model, anchorCount, log: (l) => console.log(l) });
      for (const l of retryLines(r, out)) console.log(l);
    } else if (values.untagged) {
      // Loaded here for the same reason.
      const { exportUntagged } = await import('./untagged.ts');
      const r = await exportUntagged(db, out, { model: values.model! });
      console.log(`tags:export: ${r.films} films without a committed row, ${r.anchors} anchors, ${r.batches} batches in ${out}`);
    } else {
      const r = await exportRun(db, out, { model: values.model!, batchFilms: values['batch-size'] ? Number(values['batch-size']) : undefined, anchorCount });
      console.log(`tags:export: ${r.films} films (${r.fromFixture} from the fixture), ${r.anchors} anchors, ${r.batches} batches in ${out}`);
    }
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
