/**
 * The plot-only retry of the tag validation (pre-registered, one retry): when layer 3 fails on the
 * plot-only stratum alone, every catalogue film whose first accepted row has `known` 0 is tagged again
 * with the full plot section of its English Wikipedia article (input code `pfull`), in a run folder of
 * its own. `tags:next`, `tags:save`, `tags:reopen` and `tags:validate --sessions` take that folder with
 * `--run`.
 *
 * A film keeps its stored text and its first-run row when its article has no plot section, or when the
 * full plot section gives no longer text than the stored one (a plot of up to 250 words is whole in it
 * already). The plot is cut at `RETRY_WORD_CAP` words. A batch holds its 2 anchors and as many films as
 * fit the word size of a median first-run batch. The retry draws its own 40 anchors (seed 41, 8 per
 * sitelinks quintile of the re-exported films, none from the second tagger's sample), so layer 2 can be
 * reported for it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../../../db/client.ts';
import { readFixture } from '../../../db/load-fixture.ts';
import { realSleep } from '../../http-cache.ts';
import { byQid } from '../../wikidata/queries.ts';
import type { WikipediaClient } from '../../wikipedia/client.ts';
import { cleanLead, modelText, wordCount } from '../../wikipedia/text.ts';
import { firstRows } from './assemble.ts';
import { ANCHOR_COUNT, drawAnchors, inputWords, planBatches, readCatalogue, rubricSha, writeRunFolder, type Run, type RunPlan, type TagInput } from './export.ts';
import { matchListed, RUBRIC_FILE, rubricAnchors, SMOKE_ALARM } from './lists.ts';

/** Plot words kept per film: 3,955 of the 3,973 plot sections of the first run's plot-only films fit whole. */
export const RETRY_WORD_CAP = 1200;
/** The pause after a request that missed the cache: at most 4 requests a second. */
export const REQUEST_GAP_MS = 250;
export const PROGRESS_EVERY = 200;

export interface RetryResult {
  /** Films whose first-run row has `known` 0. */
  unknown: number;
  reExported: number;
  /** Kept their stored text and first-run row: no plot section (or not a catalogue film). */
  noPlot: number;
  /** Kept their stored text and first-run row: the full plot gives no longer text than the stored one. */
  notLonger: number;
  /** Re-exported films whose plot section is cut at the cap. */
  capped: number;
  anchors: number;
  batches: number;
  batchWords: number;
  largest: number;
  requests: number;
  cached: number;
}

const sum = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0);
const median = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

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
    batchWords?: number;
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
  let noPlot = 0;
  let notLonger = 0;
  let capped = 0;
  for (const [k, id] of unknown.entries()) {
    const f = catalogue.get(id);
    const requests = client.stats.requests;
    const plot = f?.enwikiTitle ? ((await client.plot(f.enwikiTitle))?.plot ?? null) : null;
    if (client.stats.requests > requests) await sleep(REQUEST_GAP_MS);
    if ((k + 1) % PROGRESS_EVERY === 0) log(`tags:export: ${k + 1} of ${unknown.length} plot-only films, ${client.stats.requests} requests, ${client.stats.cacheHits} cached`);
    if (!f || !plot) {
      noPlot++;
      continue;
    }
    const stored = from.films.get(id)!;
    const text = modelText({ title: f.title, year: f.year, description: f.description, genres: f.genreLabels, directors: f.directors }, null, plot, RETRY_WORD_CAP);
    if (wordCount(text) <= wordCount(stored.text)) {
      notLonger++;
      continue;
    }
    if (wordCount(cleanLead(plot)) > RETRY_WORD_CAP) capped++;
    inputs.push({ ...stored, in: 'pfull', text });
  }

  const retried = inputs.map((f) => catalogue.get(f.id)!);
  const excluded = new Set([
    ...readFixture().map((f) => f.id),
    ...matchListed(retried, SMOKE_ALARM),
    ...matchListed(retried, rubricAnchors(rubric).map((a) => [a.title, a.year] as const)),
    ...sample,
  ]);
  const anchors = drawAnchors(retried, excluded, opts.anchorCount ?? ANCHOR_COUNT);
  const anchorSet = new Set(anchors);
  const words = new Map(inputs.map((f) => [f.id, inputWords(f)]));
  const batchWords = opts.batchWords ?? median(from.plan.batches.map((b) => sum(b.ids.map((id) => inputWords(from.films.get(id)!)))));
  const plan: RunPlan = {
    rubric: from.plan.rubric,
    model: opts.model ?? from.plan.model,
    batches: planBatches(
      [],
      inputs.map((f) => f.id).filter((id) => !anchorSet.has(id)),
      anchors,
      { words, budget: batchWords },
    ),
    retry: { of: from.dir, wordCap: RETRY_WORD_CAP, batchWords },
  };
  writeRunFolder(out, inputs, anchors, plan, Object.fromEntries(inputs.map((f) => [f.id, from.facts[f.id]!])));
  return {
    unknown: unknown.length,
    reExported: inputs.length,
    noPlot,
    notLonger,
    capped,
    anchors: anchors.length,
    batches: plan.batches.length,
    batchWords,
    largest: Math.max(...plan.batches.map((b) => sum(b.ids.map((id) => words.get(id)!)))),
    requests: client.stats.requests,
    cached: client.stats.cacheHits,
  };
}

export const retryLines = (r: RetryResult, out: string) => [
  `tags:export: ${r.unknown} plot-only films; ${r.reExported} re-exported with the full plot section (input pfull, cap ${RETRY_WORD_CAP} words, ${r.capped} cut at the cap)`,
  `tags:export: kept their stored text and first-run row: ${r.noPlot} without a plot section, ${r.notLonger} whose plot section is not longer than the stored text`,
  `tags:export: ${r.anchors} anchors; ${r.batches} batches of at most ${r.batchWords} words, the largest ${r.largest} words; ${r.requests} requests, ${r.cached} cached; in ${out}`,
];
