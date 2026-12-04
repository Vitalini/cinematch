/**
 * `npm run --silent tags:part -- <n> <k> --session <id> [--run data/plan-b/tagging]`
 * `npm run --silent tags:part -- --mark [--run data/plan-b/tagging]`
 *
 * In a run folder that delivers its batches in parts (`delivery.ts`): prints part k of batch n exactly as
 * `batchParts` gives it and appends the journal line `{ event: 'read', batch, session, part, of, sha256 }`
 * (the SHA-256 of the printed text). Only the session that holds the batch's claim reads it.
 *
 * `--mark` sets `"delivery": "parts"` in the folder's `plan.json` (a new file renamed over the old one) and
 * changes nothing else: the batches, the claims and the journal stay as they are.
 */
import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../../../cli.ts';
import { batchParts } from './delivery.ts';
import { DEFAULT_RUN, readRun, runPaths, type RunPlan } from './export.ts';
import { appendJournal, readClaim } from './next.ts';

/** Part `k` of batch `n` for the session that holds the batch; journals the read. */
export function readPart(dir: string, n: number, k: number, session: string): string {
  const run = readRun(dir);
  if (run.plan.delivery !== 'parts') throw new Error(`${dir} has no parts: tags:next prints a batch whole`);
  if (!run.plan.batches[n - 1]) throw new Error(`there is no batch ${n}`);
  if (readClaim(runPaths(dir).claim(n))?.session !== session) throw new Error(`batch ${n} is not held by session ${session}; only the session that holds a batch reads it`);
  const parts = batchParts(run, n);
  const text = parts[k - 1];
  if (text == null) throw new Error(`batch ${n} has parts 1 to ${parts.length}`);
  appendJournal(dir, { event: 'read', batch: n, session, part: k, of: parts.length, sha256: createHash('sha256').update(text).digest('hex') });
  return text;
}

/** Sets `"delivery": "parts"` in a run folder's plan; false when it is set already. */
export function markParts(dir: string): boolean {
  const file = runPaths(dir).plan;
  const text = readFileSync(file, 'utf8');
  const plan = JSON.parse(text) as RunPlan;
  if (plan.delivery === 'parts') return false;
  if (JSON.stringify(plan, null, 1) + '\n' !== text) throw new Error(`${file} is not as tags:export wrote it; it is left unchanged`);
  const next = `${file}.${process.pid}.tmp`;
  writeFileSync(next, JSON.stringify({ ...plan, delivery: 'parts' }, null, 1) + '\n');
  renameSync(next, file);
  return true;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { run: { type: 'string', default: DEFAULT_RUN }, session: { type: 'string' }, mark: { type: 'boolean', default: false } } });
  if (values.mark) {
    console.log(markParts(values.run) ? `${values.run}: batches delivered in parts` : `${values.run}: already delivers its batches in parts`);
    return;
  }
  const [n, k] = positionals.map(Number);
  if (!Number.isInteger(n) || !Number.isInteger(k) || n! < 1 || k! < 1 || !values.session) {
    throw new Error('usage: tags:part -- <batch> <part> --session <id> [--run <folder>] | --mark [--run <folder>]');
  }
  process.stdout.write(readPart(values.run, n!, k!, values.session));
}

if (isMain(import.meta.url)) runCli(main);
