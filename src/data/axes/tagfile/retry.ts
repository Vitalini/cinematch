/**
 * The plot-only retry of the tag validation (pre-registered, one retry): when layer 3 fails on the
 * plot-only stratum alone, every film whose first accepted row has `known` 0 is tagged again, in a run
 * folder of its own. `tags:next`, `tags:save`, `tags:reopen` and `tags:validate --sessions` take that
 * folder with `--run`.
 *
 * A film's input is its first-run input with the text built by the same function as the stored text,
 * with the whole plot section of its English Wikipedia article (input code `pfull`, no word cap). A
 * film whose article has no plot section, or a plot of 250 words or fewer, gets that text unchanged:
 * its retry input is its first-run input, input code included, and it is tagged again all the same.
 * Batches are those of the first run: 38 films and 2 anchors, the films shuffled with seed 42. The
 * retry draws its own 40 anchors (seed 41, 8 per sitelinks quintile of the retry films, none from the
 * second tagger's sample), so layer 2 can be reported for it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../../../db/client.ts';
import { readFixture } from '../../../db/load-fixture.ts';
import { realSleep } from '../../http-cache.ts';
import { byQid } from '../../wikidata/queries.ts';
import type { WikipediaClient } from '../../wikipedia/client.ts';
import { modelText } from '../../wikipedia/text.ts';
import { firstRows } from './assemble.ts';
import { ANCHOR_COUNT, BATCH_FILMS, drawAnchors, inputWords, planBatches, readCatalogue, rubricSha, SEED_ORDER, writeRunFolder, type Run, type RunPlan, type TagInput } from './export.ts';
import { matchListed, RUBRIC_FILE, rubricAnchors, SMOKE_ALARM } from './lists.ts';

/** The pause after a request that missed the cache: at most 4 requests a second. */
export const REQUEST_GAP_MS = 250;
export const PROGRESS_EVERY = 200;

export interface RetryResult {
  /** Films whose first-run row has `known` 0; every one is tagged again. */
  films: number;
  /** Films whose retry input is their first-run input: no plot section, or a plot of 250 words or fewer. */
  identical: number;
  /** Of those, films without a plot section. */
  noPlot: number;
  anchors: number;
  batches: number;
  /** The seed of the batch order. */
  seed: number;
  /** Words of a batch's input (title, directors, genres and text of its films and anchors). */
  medianWords: number;
  largestWords: number;
  requests: number;
  cached: number;
}

export async function exportRetry(
  db: Db,
  out: string,
  opts: {
    from: Run;
    client: Pick<WikipediaClient, 'plot' | 'stats'>;
    /** The second tagger's folder of the first run; its sample films are never retry anchors. */
    secondDir: string;
    model?: string;
    anchorCount?: number;
    log?: (l: string) => void;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<RetryResult> {
  const { from, client } = opts;
  if (existsSync(out)) throw new Error(`${out} exists; the retry is exported once, into a new folder`);
  const rubric = readFileSync(RUBRIC_FILE, 'utf8');
  if (rubricSha(rubric) !== from.plan.rubric) throw new Error(`the rubric changed since ${from.dir} was exported; the retry tags with the same rubric`);
  const sample = JSON.parse(readFileSync(join(opts.secondDir, 'sample.json'), 'utf8')) as string[];
  const log = opts.log ?? (() => {});
  const sleep = opts.sleep ?? realSleep;

  const catalogue = new Map((await readCatalogue(db)).map((f) => [f.id, f]));
  const unknown = [...firstRows(from).values()]
    .filter((r) => r.known === 0)
    .map((r) => r.id)
    .sort(byQid);
  const inputs: TagInput[] = [];
  let identical = 0;
  let noPlot = 0;
  for (const [k, id] of unknown.entries()) {
    const f = catalogue.get(id);
    const requests = client.stats.requests;
    const plot = f?.enwikiTitle ? ((await client.plot(f.enwikiTitle))?.plot ?? null) : null;
    if (client.stats.requests > requests) await sleep(REQUEST_GAP_MS);
    if ((k + 1) % PROGRESS_EVERY === 0) log(`tags:export: ${k + 1} of ${unknown.length} plot-only films, ${client.stats.requests} requests, ${client.stats.cacheHits} cached`);
    const stored = from.films.get(id)!;
    const text = f && plot ? modelText({ title: f.title, year: f.year, description: f.description, genres: f.genreLabels, directors: f.directors }, null, plot, Infinity) : stored.text;
    if (!plot) noPlot++;
    if (text === stored.text) identical++;
    inputs.push(text === stored.text ? stored : { ...stored, in: 'pfull', text });
  }

  const retried = inputs.flatMap((f) => catalogue.get(f.id) ?? []);
  const excluded = new Set([
    ...readFixture().map((f) => f.id),
    ...matchListed(retried, SMOKE_ALARM),
    ...matchListed(retried, rubricAnchors(rubric).map((a) => [a.title, a.year] as const)),
    ...sample,
  ]);
  const anchors = drawAnchors(retried, excluded, opts.anchorCount ?? ANCHOR_COUNT);
  const anchorSet = new Set(anchors);
  const plan: RunPlan = {
    rubric: from.plan.rubric,
    model: opts.model ?? from.plan.model,
    batches: planBatches([], inputs.map((f) => f.id).filter((id) => !anchorSet.has(id)), anchors),
    retry: { of: from.dir, seed: SEED_ORDER },
  };
  writeRunFolder(out, inputs, anchors, plan, Object.fromEntries(inputs.map((f) => [f.id, from.facts[f.id]!])));
  const byId = new Map(inputs.map((f) => [f.id, f]));
  const words = plan.batches.map((b) => b.ids.reduce((s, id) => s + inputWords(byId.get(id)!), 0)).sort((a, b) => a - b);
  return {
    films: inputs.length,
    identical,
    noPlot,
    anchors: anchors.length,
    batches: plan.batches.length,
    seed: SEED_ORDER,
    medianWords: words[Math.floor(words.length / 2)]!,
    largestWords: words.at(-1)!,
    requests: client.stats.requests,
    cached: client.stats.cacheHits,
  };
}

export const retryLines = (r: RetryResult, out: string) => [
  `tags:export: ${r.films} plot-only films, every one tagged again; ${r.films - r.identical} with the whole plot section (input pfull); ${r.identical} with their first-run input (${r.noPlot} without a plot section, ${r.identical - r.noPlot} with a plot of 250 words or fewer)`,
  `tags:export: ${r.anchors} anchors; ${r.batches} batches of ${BATCH_FILMS} films and 2 anchors, films shuffled with seed ${r.seed}; batch input ${r.medianWords} words median, ${r.largestWords} largest; ${r.requests} requests, ${r.cached} cached; in ${out}`,
];
