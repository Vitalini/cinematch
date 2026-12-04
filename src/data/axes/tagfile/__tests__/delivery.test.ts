import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batchParts, PART_CHARS } from '../delivery.ts';
import { planBatches, readRun, runPaths, writeRunFolder, type TagInput } from '../export.ts';
import { appendJournal, claimNext, readJournal } from '../next.ts';
import { markParts, readPart } from '../part.ts';
import { saveBatch } from '../save.ts';
import { voidBatches } from '../validate.ts';

// 76 films and 2 anchors: 2 batches of 38 films and 2 anchors. Texts of 40 to 1,490 words with quotes and
// non-ASCII letters; Q9005 has 9,000 words, several times the size of a part.
const words = (n: number, seed: number) => Array.from({ length: n }, (_, i) => (i % 12 === 11 ? `"wörd${(i + seed) % 7}."` : `word${(i * seed) % 13}`)).join(' ');
const FILMS: TagInput[] = Array.from({ length: 78 }, (_, k) => ({
  id: `Q${9000 + k}`,
  in: 'pfull',
  title: `Film ${k}`,
  year: 1960 + k,
  runtime: 90,
  directors: [`Director ${k}`],
  genres: ['drama'],
  text: words(k === 5 ? 9000 : 40 + 50 * (k % 30), k + 1),
}));
const ANCHORS = ['Q9076', 'Q9077'];
const LONG = 'Q9005';
const byId = new Map(FILMS.map((f) => [f.id, f]));

let tmp: string;
let dir: string;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
/** The batch input as `tags:next` prints it in a run without parts, after its `BATCH n` line. */
const batchInput = (n: number) =>
  readRun(dir)
    .plan.batches[n - 1]!.ids.map((id) => byId.get(id)!)
    .map((f) => JSON.stringify({ id: f.id, title: f.title, year: f.year, runtime: f.runtime, directors: f.directors, genres: f.genres, text: f.text }) + '\n')
    .join('');

/** The parts without their marker and END lines; a film line that goes on joins its next piece after one space. */
function rejoin(parts: readonly string[]): string {
  return parts
    .map((part, k) => {
      const lines = part.split('\n');
      expect(lines.pop()).toBe('');
      expect(lines.pop()).toBe(`END PART ${k + 1} of ${parts.length}`);
      const from = lines[0]!.startsWith('CONTINUED: ');
      const on = lines.at(-1)!.startsWith('TO BE CONTINUED: ');
      const body = lines.slice(from ? 1 : 0, on ? -1 : undefined);
      if (from || on) expect(body).toHaveLength(1);
      return body.join('\n') + (on ? ' ' : '\n');
    })
    .join('');
}

/** Valid output for a batch: levels 1-5 in turn on every axis. */
function tagBatch(n: number) {
  const lines = readRun(dir).plan.batches[n - 1]!.ids.map((id, k) => `${id} ${String((k % 5) + 1).repeat(4)} 1 0 10 cozy:0.80`);
  writeFileSync(runPaths(dir).out(n), lines.join('\n') + '\n');
}

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'cm-delivery-'));
  dir = join(tmp, 'run');
  const plan = { rubric: '000000000000', model: 'test-model', batches: planBatches([], FILMS.slice(0, 76).map((f) => f.id), ANCHORS) };
  writeRunFolder(dir, FILMS, ANCHORS, plan, Object.fromEntries(FILMS.map((f) => [f.id, { rating: null, genres: ['drama'] }])));
});

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('a run folder without the delivery field', () => {
  it('prints the films with tags:next, has no parts and saves without read lines, as before', () => {
    const r = claimNext(dir, 's0');
    expect(r).toMatchObject({ kind: 'batch', batch: 1, parts: null });
    expect(() => readPart(dir, 1, 1, 's0')).toThrow('has no parts');
    tagBatch(1);
    expect(saveBatch(dir, 1).result).toBe('PASS');
  });
});

describe('tags:part --mark', () => {
  it('adds the delivery field to plan.json and leaves the batches, the claims and the journal as they are', () => {
    expect(claimNext(dir, 's1')).toMatchObject({ kind: 'batch', batch: 2, parts: null });
    const p = runPaths(dir);
    const [plan, journal, claim] = [p.plan, p.journal, p.claim(2)].map((f) => readFileSync(f, 'utf8'));
    expect(markParts(dir)).toBe(true);
    expect(readFileSync(p.plan, 'utf8')).toBe(plan!.replace(/\n}\n$/, ',\n "delivery": "parts"\n}\n'));
    expect(readFileSync(p.journal, 'utf8')).toBe(journal);
    expect(readFileSync(p.claim(2), 'utf8')).toBe(claim);
    expect(markParts(dir)).toBe(false);
  });
});

describe('a batch delivered in parts', () => {
  it('splits every batch into parts of at most 14,000 characters that rejoin to exactly the batch input', () => {
    const run = readRun(dir);
    expect(JSON.stringify(byId.get(LONG)).length).toBeGreaterThan(3 * PART_CHARS);
    for (const { n, ids } of run.plan.batches) {
      const parts = batchParts(run, n);
      for (const part of parts) expect(part.length).toBeLessThanOrEqual(PART_CHARS);
      expect(sha256(rejoin(parts))).toBe(sha256(batchInput(n)));
      if (ids.includes(LONG)) {
        // The long film fills parts of its own, each piece marked.
        const own = parts.filter((part) => part.includes(LONG));
        expect(own.length).toBeGreaterThanOrEqual(4);
        expect(own.slice(1).every((part) => part.startsWith(`CONTINUED: the line of film ${LONG} `))).toBe(true);
      }
    }
  });

  it('gives the session the batch number and its number of parts with tags:next', () => {
    expect(claimNext(dir, 's1')).toMatchObject({ kind: 'batch', batch: 2, again: true, parts: batchParts(readRun(dir), 2).length });
  });

  it('prints a part only to the session that holds the batch, and journals every read', () => {
    const parts = batchParts(readRun(dir), 2);
    expect(() => readPart(dir, 2, 1, 's2')).toThrow('not held by session s2');
    expect(() => readPart(dir, 1, 1, 's0')).toThrow('not held by session s0');
    expect(() => readPart(dir, 2, parts.length + 1, 's1')).toThrow(`batch 2 has parts 1 to ${parts.length}`);
    expect(readPart(dir, 2, 1, 's1')).toBe(parts[0]);
    expect(readJournal(dir).at(-1)).toMatchObject({ event: 'read', batch: 2, session: 's1', part: 1, of: parts.length, sha256: sha256(parts[0]!) });
  });

  it('refuses a save while a part is unread, keeps the batch with its session, and saves once every part is read', () => {
    const of = batchParts(readRun(dir), 2).length;
    for (let k = 3; k < of; k++) readPart(dir, 2, k, 's1');
    tagBatch(2);
    const saves = readJournal(dir).filter((l) => l.event === 'save').length;
    expect(saveBatch(dir, 2)).toMatchObject({ result: 'REJECT', kind: 'unread', reasons: [`parts 2 ${of} of ${of}`] });
    expect(existsSync(runPaths(dir).tags(2))).toBe(false);
    expect(readJournal(dir).filter((l) => l.event === 'save')).toHaveLength(saves);
    expect(claimNext(dir, 's1')).toMatchObject({ kind: 'batch', batch: 2, again: true });
    readPart(dir, 2, 2, 's1');
    readPart(dir, 2, of, 's1');
    expect(saveBatch(dir, 2).result).toBe('PASS');
  });

  it('lists as void every accepted batch without a read line for each part by the session that saved it', () => {
    // Batch 1 was saved before the run delivered in parts.
    expect(voidBatches(readRun(dir))).toEqual([1]);
    const journal = readFileSync(runPaths(dir).journal, 'utf8');
    appendJournal(dir, { event: 'save', batch: 2, session: 's9', result: 'PASS', reasons: [], flags: [] });
    expect(voidBatches(readRun(dir))).toEqual([1, 2]);
    writeFileSync(runPaths(dir).journal, journal);
  });
});
