/**
 * Tags for the films that are new to the catalogue: a run folder with only the films without a
 * committed row, and the merge of its rows into the tag file. `tags:next`, `tags:save`, `tags:part`
 * and `tags:reopen` take the folder with `--run`.
 *
 * The run also holds films that have a committed row, as anchors: their new rows are compared with the
 * committed ones (`tags:validate --merge-check`) and never written. A batch has at most 40 films with at
 * most 10 anchors among them; the run has up to 40 anchors, and all batches have the same size, give or
 * take one film.
 *
 * A second tagger rates every kids-relevant new film (`tags:validate --second-export`). The merged row
 * takes the higher age, and it is a family film only when both taggers say so.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { Db } from '../../../db/client.ts';
import { readFixture } from '../../../db/load-fixture.ts';
import { shuffle } from '../../../eval/prng.ts';
import { byQid } from '../../wikidata/queries.ts';
import { parseTagFile, readTagFile, type TagRow } from '../tagfile.ts';
import { firstRows, listed, noRow } from './assemble.ts';
import { AXES, type TagLine } from './check.ts';
import { ANCHOR_COUNT, drawAnchors, factsOf, inputOf, readCatalogue, readRun, rubricSha, SEED_ORDER, writeRunFolder, type ExportResult, type Run, type RunBatch } from './export.ts';
import { matchListed, RUBRIC_FILE, rubricAnchors, SMOKE_ALARM } from './lists.ts';
import { anchorChecks, checkLine, distances, layer1, verdict, writeSecondParts } from './validate.ts';

/** Films of a batch, anchors included. */
export const BATCH_SIZE = 40;
export const MAX_ANCHORS_PER_BATCH = 10;
/** A film tagged as a family film, or with this age or a lower one, needs a second rating. */
export const KIDS_RELEVANT_AGE = 12;

export function committedText(): string {
  const text = readTagFile();
  if (text == null) throw new Error('catalog/film-tags.jsonl is missing');
  return text;
}

/** The fewest batches that hold the films and their anchors, and the number of anchors. */
export function untaggedSize(films: number): { batches: number; anchors: number } {
  const anchors = (batches: number) => Math.min(ANCHOR_COUNT, MAX_ANCHORS_PER_BATCH * batches);
  let batches = 1;
  while (films + anchors(batches) > BATCH_SIZE * batches) batches++;
  return { batches, anchors: anchors(batches) };
}

/** Deals the films (shuffled with seed 42) and then the anchors over the batches in turn, and shuffles each batch. */
export function dealBatches(films: readonly string[], anchors: readonly string[], batches: number): RunBatch[] {
  const queue = [...shuffle([...films].sort(byQid), SEED_ORDER), ...anchors];
  const anchorSet = new Set(anchors);
  return Array.from({ length: batches }, (_, k) => {
    const own = queue.filter((_id, j) => j % batches === k);
    return { n: k + 1, ids: shuffle(own, SEED_ORDER * 1000 + k + 1), anchors: own.filter((id) => anchorSet.has(id)) };
  });
}

/** Writes the run folder of the catalogue films without a committed row. */
export async function exportUntagged(db: Db, out: string, opts: { model: string; committed?: readonly TagRow[] }): Promise<ExportResult> {
  if (existsSync(out)) throw new Error(`${out} exists; a tagging run is exported once, into a new folder`);
  const committed = new Map((opts.committed ?? parseTagFile(committedText())).map((r) => [r.id, r]));
  const rubric = readFileSync(RUBRIC_FILE, 'utf8');
  const sha = rubricSha(rubric);
  const catalogue = await readCatalogue(db);
  const untagged = catalogue.filter((f) => !committed.has(f.id));
  if (untagged.length === 0) throw new Error('every catalogue film has a committed row; nothing to tag');

  // An anchor is tagged again under the terms of its committed row: the same rubric and the same kind of input.
  const comparable = catalogue.filter((f) => {
    const r = committed.get(f.id);
    return r?.in === 'p250' && r.rubric === sha;
  });
  const excluded = new Set([
    ...readFixture().map((f) => f.id),
    ...matchListed(comparable, SMOKE_ALARM),
    ...matchListed(comparable, rubricAnchors(rubric).map((a) => [a.title, a.year] as const)),
  ]);
  const size = untaggedSize(untagged.length);
  const anchors = drawAnchors(comparable, excluded, size.anchors);
  const anchorSet = new Set(anchors);
  const films = catalogue.filter((f) => !committed.has(f.id) || anchorSet.has(f.id));
  const batches = dealBatches(untagged.map((f) => f.id), anchors, size.batches);
  writeRunFolder(out, films.map(inputOf), anchors, { rubric: sha, model: opts.model, batches, untagged: true }, factsOf(films));
  return { films: untagged.length, fromFixture: 0, anchors: anchors.length, batches: batches.length };
}

/** A run folder of `tags:export --untagged`; refuses any other. */
export function readUntagged(dir: string): Run {
  const run = readRun(dir);
  if (!run.plan.untagged) throw new Error(`${dir} is not a run of the films without a committed row (tags:export --untagged)`);
  return run;
}

/** The accepted rows of the run's new films, without the anchors; refuses while one has no row. */
function newRows(run: Run): TagRow[] {
  const rows = firstRows(run);
  const anchors = new Set(run.plan.batches.flatMap((b) => b.anchors));
  const ids = [...run.films.keys()].filter((id) => !anchors.has(id));
  const missing = noRow(ids, rows);
  if (missing.length > 0) throw new Error(`${missing.length} new films have no accepted row (${listed(missing)}); nothing written`);
  return ids.map((id) => rows.get(id)!);
}

export const kidsRelevant = (r: Pick<TagRow, 'fam' | 'age'>): boolean => r.fam === 1 || r.age <= KIDS_RELEVANT_AGE;

/** Writes the second tagger's input: every kids-relevant new film. */
export function secondUntaggedExport(run: Run, out: string): { films: number; parts: number } {
  const ids = shuffle(newRows(run).filter(kidsRelevant).map((r) => r.id).sort(byQid), SEED_ORDER);
  return { films: ids.length, parts: writeSecondParts(out, ids, run.films).length };
}

/** The tag file with the rows of the run's new films; every committed line stays as it is, byte for byte. */
export function mergeRun(run: Run, committed: string, second: readonly TagLine[]): { text: string; added: number; secondRated: number } {
  const lines = new Map(committed.split('\n').filter((l) => l.trim() !== '').map((l) => [(JSON.parse(l) as TagRow).id, l]));
  const again = new Map(second.map((l) => [l.id, l]));
  const rows = newRows(run);
  const held = rows.filter((r) => lines.has(r.id)).map((r) => r.id);
  if (held.length > 0) throw new Error(`${held.length} films of the run have a committed row already (${listed(held)}); nothing written`);
  const unrated = rows.filter((r) => kidsRelevant(r) && !again.has(r.id)).map((r) => r.id);
  if (unrated.length > 0) throw new Error(`${unrated.length} kids-relevant films have no second rating (${listed(unrated)}); nothing written`);
  for (const r of rows) {
    const s = again.get(r.id);
    lines.set(r.id, JSON.stringify(s ? { ...r, fam: r.fam === 1 && s.fam === 1 ? 1 : 0, age: Math.max(r.age, s.age) } : r));
  }
  const text = [...lines].sort(([a], [b]) => byQid(a, b)).map(([, l]) => l).join('\n') + '\n';
  return { text, added: rows.length, secondRated: rows.filter((r) => again.has(r.id)).length };
}

/** The report of a run before its merge: every batch accepted, and the anchors against their committed rows. */
export function mergeCheck(run: Run, committed: readonly TagRow[]): string[] {
  const reference = new Map(committed.map((r) => [r.id, r]));
  const rows = firstRows(run);
  const pairs = run.plan.batches.flatMap((b) => b.anchors).flatMap((id) => {
    const [now, before] = [rows.get(id), reference.get(id)];
    return now && before ? AXES.map((a) => Math.abs(now[a] - before[a])) : [];
  });
  const accepted = layer1(run, rows, run.films.keys(), 'merge check');
  const checks = [...accepted.checks, ...anchorChecks(distances(pairs), 'merge check')];
  return [...accepted.lines, ...checks.map(checkLine), verdict(checks)];
}
