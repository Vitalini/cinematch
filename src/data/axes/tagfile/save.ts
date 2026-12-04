/**
 * `npm run tags:save -- <n> [--run data/plan-b/tagging]`
 *
 * Parses `batches/<n>.out.txt`, runs the checker and, on PASS, writes `batches/<n>.tags.jsonl` (rows in
 * the tag-file format) and frees the claim. Every save appends a journal line `{ batch, session,
 * attempt, started, ended, seconds, rows, result, reasons, flags }`. Batches 1-10 get their drift check
 * together: once all of them are accepted, each is compared with their pooled mean, and a batch that
 * drifts is reopened (its output moved aside, a journal line written) for `tags:next` to hand out again.
 */
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../../../cli.ts';
import { tagRowSchema, type TagRow } from '../tagfile.ts';
import { axisMeans, checkBatch, driftReasons, POOLED_BATCHES, type TagLine } from './check.ts';
import { DEFAULT_RUN, readRun, runPaths, type Run } from './export.ts';
import { appendJournal, readClaim } from './next.ts';

export interface SaveResult {
  result: 'PASS' | 'REJECT';
  reasons: string[];
  flags: string[];
  /** Batches the pooled drift check of batches 1-10 reopened. */
  reopened: number[];
}

/** The accepted rows of a batch, or null when it has no accepted output. */
export function acceptedRows(dir: string, n: number): TagRow[] | null {
  const file = runPaths(dir).tags(n);
  if (!existsSync(file)) return null;
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => tagRowSchema.parse(JSON.parse(l)));
}

const asLine = (r: TagRow): TagLine => ({ id: r.id, t: r.t, p: r.p, i: r.i, c: r.c, known: r.known, fam: r.fam, age: r.age, m: r.m });

/** Accepted non-anchor rows of the given batches. */
function ownRows(run: Run, batches: readonly number[]): Map<number, TagLine[]> {
  const out = new Map<number, TagLine[]>();
  for (const n of batches) {
    const rows = acceptedRows(run.dir, n);
    const anchors = new Set(run.plan.batches[n - 1]!.anchors);
    if (rows) out.set(n, rows.filter((r) => !anchors.has(r.id)).map(asLine));
  }
  return out;
}

const pooledDone = (dir: string) => existsSync(runPaths(dir).pooled);

/** Once batches 1-10 are all accepted: compares each with their pooled mean and reopens the ones that drift. */
function pooledCheck(run: Run, now: Date): number[] {
  const first = run.plan.batches.slice(0, POOLED_BATCHES).map((b) => b.n);
  const rows = ownRows(run, first);
  if (rows.size < first.length) return [];
  const pooled = axisMeans([...rows.values()].flat())!;
  const reopened: number[] = [];
  for (const [n, own] of rows) {
    const reasons = driftReasons(own, pooled, `pooled batches 1-${first.length}`);
    if (reasons.length === 0) continue;
    renameSync(runPaths(run.dir).tags(n), runPaths(run.dir).tags(n).replace(/\.tags\.jsonl$/, `.reopened-${now.getTime()}.jsonl`));
    appendJournal(run.dir, { event: 'pooled', batch: n, ended: now.toISOString(), result: 'REJECT', reasons });
    reopened.push(n);
  }
  writeFileSync(runPaths(run.dir).pooled, JSON.stringify({ date: now.toISOString(), batches: first, reopened }) + '\n');
  return reopened;
}

export function saveBatch(dir: string, n: number, opts: { now?: Date } = {}): SaveResult {
  const now = opts.now ?? new Date();
  const run = readRun(dir);
  const p = runPaths(dir);
  const batch = run.plan.batches[n - 1];
  if (!batch) throw new Error(`there is no batch ${n}`);
  if (existsSync(p.tags(n))) throw new Error(`batch ${n} is already accepted`);
  const claim = readClaim(p.claim(n));
  if (!claim) throw new Error(`batch ${n} has no claim: run tags:next first`);
  if (!existsSync(p.out(n))) throw new Error(`no ${p.out(n)}`);

  const others = run.plan.batches.map((b) => b.n).filter((k) => k !== n);
  const reference = n <= POOLED_BATCHES && !pooledDone(dir) ? null : [...ownRows(run, others).values()].flat();
  const check = checkBatch({ batch: n, ids: batch.ids, anchors: new Set(batch.anchors), text: readFileSync(p.out(n), 'utf8'), facts: run.facts, reference });

  if (check.result === 'PASS') {
    const date = now.toISOString().slice(0, 10);
    const rows = check.rows.map((r) =>
      tagRowSchema.parse({ id: r.id, t: r.t, p: r.p, i: r.i, c: r.c, m: r.m, fam: r.fam, age: r.age, known: r.known, in: run.films.get(r.id)!.in, model: run.plan.model, rubric: run.plan.rubric, date }),
    );
    writeFileSync(p.tags(n), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    rmSync(p.claim(n));
  }
  appendJournal(dir, {
    event: 'save',
    batch: n,
    session: claim.session,
    attempt: claim.attempt,
    started: claim.started,
    ended: now.toISOString(),
    seconds: Math.round((now.getTime() - Date.parse(claim.started)) / 1000),
    rows: check.rows.length,
    result: check.result,
    reasons: check.reasons,
    flags: check.flags,
  });
  const reopened = check.result === 'PASS' && !pooledDone(dir) ? pooledCheck(run, now) : [];
  return { result: check.result, reasons: check.reasons, flags: check.flags, reopened };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { run: { type: 'string', default: DEFAULT_RUN } } });
  const n = Number(positionals[0]);
  if (!Number.isInteger(n) || n < 1) throw new Error('usage: tags:save -- <batch number>');
  const r = saveBatch(values.run, n);
  console.log(`${r.result} batch ${n}`);
  for (const reason of r.reasons) console.log(`  reason: ${reason}`);
  for (const flag of r.flags) console.log(`  flag: ${flag}`);
  if (r.reopened.length > 0) console.log(`  pooled drift check of batches 1-${POOLED_BATCHES}: reopened ${r.reopened.join(', ')}`);
  if (r.result === 'REJECT') process.exitCode = 1;
}

if (isMain(import.meta.url)) runCli(main);
