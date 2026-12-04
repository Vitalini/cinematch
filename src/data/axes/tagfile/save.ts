/**
 * `npm run tags:save -- <n> [--run data/plan-b/tagging]`
 * `npm run tags:save -- --recheck [--run data/plan-b/tagging]`
 *
 * Parses `batches/<n>.out.txt`, runs the checker and, on PASS, writes `batches/<n>.tags.jsonl` (rows in
 * the tag-file format) and frees the claim. Every save appends a journal line `{ batch, session,
 * attempt, started, ended, seconds, rows, result, reasons, flags, checker }`. The command prints only
 * what cannot steer a tag's content: `PASS batch <n>`; on a structure reject (R1, R2) `REJECT batch <n>`
 * and the format reasons, and the session tags the batch again; on a statistics reject (R3, R4) the
 * line `REJECT statistics`, and the batch is released (`release` in the journal, output to
 * `discarded/`) for another session. Flags and the detail of a statistics reject stay in the journal.
 * Batches 1-10 get their drift check together: once all of them are accepted, each is compared with
 * their pooled mean, and a batch that drifts is reopened for `tags:next` to hand out again.
 * `--recheck` runs the current checker over the output of every accepted batch and writes a `recheck`
 * line with its result and flags.
 *
 * In a run that delivers its batches in parts (`delivery.ts`), a save goes to the checker only when the
 * journal has a read line by the saving session for every part of the batch; otherwise it prints
 * `REJECT batch <n> unread: parts <list> of <K>`, writes nothing, and the batch stays with the session.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../../../cli.ts';
import { tagRowSchema, type TagRow } from '../tagfile.ts';
import { axisMeans, checkBatch, driftReasons, POOLED_BATCHES, sortMoods, type TagLine } from './check.ts';
import { batchParts, unreadParts } from './delivery.ts';
import { DEFAULT_RUN, readRun, runPaths, type Run } from './export.ts';
import { appendJournal, readClaim, readJournal } from './next.ts';
import { discardBatch } from './reopen.ts';

export interface SaveResult {
  result: 'PASS' | 'REJECT';
  /** `unread`: a part of the batch has no read line by the saving session; the checker did not run. */
  kind: 'structure' | 'statistics' | 'unread' | null;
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

const asLine = (r: TagLine): TagLine => ({ id: r.id, t: r.t, p: r.p, i: r.i, c: r.c, known: r.known, fam: r.fam, age: r.age, m: r.m });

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
    discardBatch(run.dir, n, 'pooled', reasons, now);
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
  if (run.plan.delivery === 'parts') {
    const of = batchParts(run, n).length;
    const unread = unreadParts(readJournal(dir), n, claim.session, of);
    if (unread.length > 0) return { result: 'REJECT', kind: 'unread', reasons: [`parts ${unread.join(' ')} of ${of}`], flags: [], reopened: [] };
  }

  const check = checkOutput(run, n);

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
  if (check.kind === 'statistics') discardBatch(dir, n, 'release', ['statistics reject: released for another session'], now);
  const reopened = check.result === 'PASS' && !pooledDone(dir) ? pooledCheck(run, now) : [];
  return { result: check.result, kind: check.kind, reasons: check.reasons, flags: check.flags, reopened };
}

/** The checker on a batch's output, with the drift reference of a save at this moment. */
function checkOutput(run: Run, n: number) {
  const batch = run.plan.batches[n - 1]!;
  const others = run.plan.batches.map((b) => b.n).filter((k) => k !== n);
  const reference = n <= POOLED_BATCHES && !pooledDone(run.dir) ? null : [...ownRows(run, others).values()].flat();
  return checkBatch({ ids: batch.ids, anchors: new Set(batch.anchors), text: readFileSync(runPaths(run.dir).out(n), 'utf8'), facts: run.facts, reference });
}

/**
 * Runs the current checker over the output of every accepted batch; the output must give the accepted
 * rows. Writes one `recheck` journal line per batch (result, reasons, flags) and returns the results.
 */
export function recheckAccepted(dir: string, opts: { now?: Date } = {}): Array<{ batch: number; result: 'PASS' | 'REJECT'; reasons: string[]; flags: string[] }> {
  const now = opts.now ?? new Date();
  const run = readRun(dir);
  // Moods of equal fit may be stored in the order they were written (checker version 1).
  const same = (a: TagLine, b: TagLine) => JSON.stringify(asLine(a)) === JSON.stringify({ ...asLine(b), m: sortMoods(b.m) });
  const out = [];
  for (const { n } of run.plan.batches) {
    const accepted = acceptedRows(dir, n);
    if (!accepted) continue;
    const check = checkOutput(run, n);
    const reasons = [...check.reasons];
    if (check.result === 'PASS' && !check.rows.every((r, k) => same(r, accepted[k]!))) reasons.push('the output does not give the accepted rows');
    const result: 'PASS' | 'REJECT' = reasons.length === 0 ? 'PASS' : 'REJECT';
    appendJournal(dir, { event: 'recheck', batch: n, ended: now.toISOString(), result, reasons, flags: check.flags });
    out.push({ batch: n, result, reasons, flags: check.flags });
  }
  return out;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { run: { type: 'string', default: DEFAULT_RUN }, recheck: { type: 'boolean', default: false } } });
  if (values.recheck) {
    const results = recheckAccepted(values.run);
    for (const r of results) console.log(`${r.result} batch ${r.batch}${r.reasons.length ? `: ${r.reasons.join('; ')}` : ''}; flags ${r.flags.length}`);
    const failed = results.filter((r) => r.result === 'REJECT').length;
    console.log(`recheck: ${results.length} accepted batches, ${failed} rejected`);
    if (failed > 0) process.exitCode = 1;
    return;
  }
  const n = Number(positionals[0]);
  if (!Number.isInteger(n) || n < 1) throw new Error('usage: tags:save -- <batch number> | --recheck');
  const r = saveBatch(values.run, n);
  if (r.result === 'PASS') console.log(`PASS batch ${n}`);
  else if (r.kind === 'unread') console.log(`REJECT batch ${n} unread: ${r.reasons[0]}`);
  else if (r.kind === 'statistics') console.log('REJECT statistics');
  else {
    console.log(`REJECT batch ${n}`);
    for (const reason of r.reasons) console.log(`  reason: ${reason}`);
  }
  if (r.result === 'REJECT') process.exitCode = 1;
}

if (isMain(import.meta.url)) runCli(main);
