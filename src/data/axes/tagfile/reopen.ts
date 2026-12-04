/**
 * `npm run tags:reopen -- <n> [<n> ...] --reason <text> [--run data/plan-b/tagging]`
 *
 * Hands batches out again for a fresh blind tagging: the batch's output, its accepted rows and its
 * claim move to `discarded/` (`<n>-<time>.out.txt`, `.tags.jsonl`, `.claim.json`), where no command
 * reads them, and a journal line `{ event: 'reopen', batch, reasons }` is written. The pooled drift
 * check and the release after a statistics reject use the same path. A batch whose claim or output was
 * written in the last 3 minutes is refused: a session may still be working on it.
 */
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../../../cli.ts';
import { DEFAULT_RUN, readRun, runPaths } from './export.ts';
import { appendJournal } from './next.ts';

export const BUSY_MS = 3 * 60_000;

const batchFiles = (dir: string, n: number) => {
  const p = runPaths(dir);
  return ([[p.out(n), 'out.txt'], [p.tags(n), 'tags.jsonl'], [p.claim(n), 'claim.json']] as const).filter(([f]) => existsSync(f));
};

/** Moves a batch's output, accepted rows and claim to `discarded/` and writes the journal line. */
export function discardBatch(dir: string, n: number, event: 'pooled' | 'reopen' | 'release', reasons: string[], now: Date): void {
  const to = runPaths(dir).discarded;
  mkdirSync(to, { recursive: true });
  for (const [file, kind] of batchFiles(dir, n)) renameSync(file, join(to, `${n}-${now.getTime()}.${kind}`));
  appendJournal(dir, { event, batch: n, ended: now.toISOString(), reasons });
}

export function reopenBatches(dir: string, batches: readonly number[], reason: string, opts: { now?: Date } = {}): void {
  const now = opts.now ?? new Date();
  const run = readRun(dir);
  for (const n of batches) {
    if (!run.plan.batches[n - 1]) throw new Error(`there is no batch ${n}`);
    const files = batchFiles(dir, n);
    if (files.length === 0) throw new Error(`batch ${n} has no output, accepted rows or claim to reopen`);
    if (files.some(([f]) => now.getTime() - statSync(f).mtimeMs < BUSY_MS)) throw new Error(`batch ${n} was written less than 3 minutes ago; a session may still be working on it`);
  }
  for (const n of batches) discardBatch(dir, n, 'reopen', [reason], now);
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { run: { type: 'string', default: DEFAULT_RUN }, reason: { type: 'string' } } });
  const batches = positionals.map(Number);
  if (batches.length === 0 || batches.some((n) => !Number.isInteger(n) || n < 1) || !values.reason) {
    throw new Error('usage: tags:reopen -- <batch number> [...] --reason <text>');
  }
  reopenBatches(values.run, batches, values.reason);
  console.log(`reopened ${batches.join(', ')}`);
}

if (isMain(import.meta.url)) runCli(main);
