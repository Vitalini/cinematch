/**
 * `npm run tags:next -- --session <id> [--run data/plan-b/tagging] [--max 3]`
 *
 * Claims the lowest-numbered batch that has no accepted output (`batches/<n>.tags.jsonl`), no live
 * claim and no earlier start by this session, and prints `BATCH <n>` and its films as JSON lines. The claim is an exclusive create of
 * `claims/<n>.json`, so two sessions running at once always get different batches; a session that
 * holds a live claim gets the same batch back. A claim older than 30 minutes without an accepted output
 * is stale: the next session takes it over (an atomic rename, so one session wins) and the batch is
 * redone from scratch. Prints `DONE` when every batch is accepted, `WAIT` when every open batch is
 * claimed, and `SESSION FULL` when the session already took `--max` batches.
 *
 * In a run that delivers its batches in parts (`delivery.ts`) the films are not printed: `BATCH <n>`, the
 * number of films and of parts, and the command that prints a part (`tags:part`).
 */
import { appendFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../../../cli.ts';
import { CHECKER_VERSION } from './check.ts';
import { batchParts, filmLine } from './delivery.ts';
import { DEFAULT_RUN, readRun, runPaths, type TagInput } from './export.ts';

export const STALE_MS = 30 * 60_000;
export const SESSION_BATCHES = 3;

export interface Claim {
  batch: number;
  session: string;
  attempt: number;
  started: string;
}

export interface JournalLine {
  event: 'start' | 'save' | 'pooled' | 'reopen' | 'release' | 'recheck' | 'read';
  batch: number;
  /** The checker version that wrote the line (`CHECKER_VERSION`); 1 on the lines written before version 2. */
  checker?: number;
  session?: string;
  attempt?: number;
  started?: string;
  ended?: string;
  seconds?: number;
  rows?: number;
  result?: 'PASS' | 'REJECT';
  reasons?: string[];
  flags?: string[];
  /** A `read` line: part `part` of the batch's `of` parts, and the SHA-256 of the printed part. */
  part?: number;
  of?: number;
  sha256?: string;
}

export type NextResult =
  /** `parts`: the batch's number of parts in a run that delivers in parts, otherwise null. */
  | { kind: 'batch'; batch: number; attempt: number; again: boolean; films: TagInput[]; parts: number | null }
  | { kind: 'done' }
  | { kind: 'wait' }
  | { kind: 'full'; batches: number };

export const readJournal = (dir: string): JournalLine[] => {
  const file = runPaths(dir).journal;
  return existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => JSON.parse(l) as JournalLine)
    : [];
};

export const appendJournal = (dir: string, line: JournalLine) =>
  appendFileSync(runPaths(dir).journal, JSON.stringify({ ...line, checker: CHECKER_VERSION }) + '\n');

/** A claim file's content, or null while its writer has created but not yet written it. */
export function readClaim(file: string): Claim | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Claim;
  } catch {
    return null;
  }
}

const isStale = (c: Claim | null, now: Date) => c != null && now.getTime() - Date.parse(c.started) > STALE_MS;

export function claimNext(dir: string, session: string, opts: { now?: Date; max?: number } = {}): NextResult {
  const now = opts.now ?? new Date();
  const run = readRun(dir);
  const p = runPaths(dir);
  const accepted = (n: number) => existsSync(p.tags(n));
  const handOut = (n: number, attempt: number, again: boolean): NextResult => ({
    kind: 'batch',
    batch: n,
    attempt,
    again,
    films: run.plan.batches[n - 1]!.ids.map((id) => run.films.get(id)!),
    parts: run.plan.delivery === 'parts' ? batchParts(run, n).length : null,
  });
  const open = run.plan.batches.map((b) => b.n).filter((n) => !accepted(n));
  if (open.length === 0) return { kind: 'done' };

  for (const n of open) {
    const c = readClaim(p.claim(n));
    if (c?.session === session) return handOut(n, c.attempt, true);
  }
  const journal = readJournal(dir);
  const started = new Set(journal.filter((l) => l.event === 'start' && l.session === session).map((l) => l.batch));
  if (started.size >= (opts.max ?? SESSION_BATCHES)) return { kind: 'full', batches: started.size };

  // A session never gets a batch it started before (one released after a statistics reject).
  for (const n of open.filter((k) => !started.has(k))) {
    const file = p.claim(n);
    if (existsSync(file)) {
      if (!isStale(readClaim(file), now)) continue;
      try {
        renameSync(file, `${file}.stale-${now.getTime()}-${session}`);
      } catch {
        continue; // Another session took it over first.
      }
      rmSync(p.out(n), { force: true });
    }
    const claim: Claim = { batch: n, session, attempt: journal.filter((l) => l.event === 'start' && l.batch === n).length + 1, started: now.toISOString() };
    try {
      writeFileSync(file, JSON.stringify(claim) + '\n', { flag: 'wx' });
    } catch {
      continue; // Claimed by another session a moment ago.
    }
    appendJournal(dir, { event: 'start', batch: n, session, attempt: claim.attempt, started: claim.started });
    return handOut(n, claim.attempt, false);
  }
  return { kind: 'wait' };
}

async function main() {
  const { values } = parseArgs({ options: { session: { type: 'string' }, run: { type: 'string', default: DEFAULT_RUN }, max: { type: 'string' } } });
  if (!values.session || !/^[A-Za-z0-9._-]{1,40}$/.test(values.session)) throw new Error('usage: tags:next -- --session <id: letters, digits, . _ ->');
  const r = claimNext(values.run, values.session, { max: values.max ? Number(values.max) : undefined });
  if (r.kind === 'done') console.log('DONE');
  else if (r.kind === 'wait') console.log('WAIT: every open batch is claimed by another session');
  else if (r.kind === 'full') console.log(`SESSION FULL: this session took ${r.batches} batches; end it and start a new session`);
  else {
    console.log(`BATCH ${r.batch}`);
    if (r.parts == null) for (const f of r.films) console.log(filmLine(f));
    else {
      console.log(`films: ${r.films.length}\nparts: ${r.parts}`);
      console.log(`read part K, for K = 1 to ${r.parts}: npm run --silent tags:part -- ${r.batch} K --run ${values.run} --session ${values.session}`);
    }
  }
}

if (isMain(import.meta.url)) runCli(main);
