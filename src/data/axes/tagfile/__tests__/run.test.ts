import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../../db/client.ts';
import { loadFixture, readFixture } from '../../../../db/load-fixture.ts';
import { film, filmText } from '../../../../db/schema.ts';
import { assembleRun } from '../assemble.ts';
import { exportRun, planBatches, readRun, runPaths } from '../export.ts';
import { claimNext, readJournal, STALE_MS } from '../next.ts';
import { BUSY_MS, reopenBatches } from '../reopen.ts';
import { recheckAccepted, saveBatch } from '../save.ts';

const fixture = readFixture();
const FIXTURE_IDS = fixture.map((f) => f.id);
let h: DbHandle;
let tmp: string;
let dir: string;

/** The run's clock: every claim and save passes one of these times, so no claim turns stale by today's date. */
const t0 = new Date('2026-12-06T10:00:00Z');
/** Just after the claims of `t0` are stale. */
const later = new Date(t0.getTime() + STALE_MS + 1000);
/** Late enough after `later` to reopen a batch; the claims of `later` still hold. */
const reopened = new Date(later.getTime() + BUSY_MS + 1000);

/** Valid lines for a batch: levels 1-5 in turn on every axis, ages at the hidden rating age (10 when unrated). */
function tagBatch(n: number) {
  const run = readRun(dir);
  const lines = run.plan.batches[n - 1]!.ids.map((id, k) => {
    const l = (k % 5) + 1;
    return `${id} ${l}${l}${l}${l} 1 0 ${run.facts[id]!.rating ?? 10} cozy:0.80`;
  });
  writeFileSync(runPaths(dir).out(n), lines.join('\n') + '\n');
}

beforeAll(async () => {
  h = await openDb('memory:');
  // 44 fixture films in the catalogue (the other 4 come from the fixture file) and 120 other films with
  // full text; 10 anchors, so the 5 batches of this small run hold each anchor once.
  await loadFixture(h.db, fixture.slice(0, 44));
  const others = Array.from({ length: 120 }, (_, k) => ({ id: `Q${7000 + k}`, title: `Film ${k}`, year: 1950 + (k % 70), sitelinks: k * 5, minAge: k % 3 === 0 ? 13 : null }));
  await h.db.insert(film).values(others);
  await h.db.insert(filmText).values(others.map((f) => ({ filmId: f.id, textEn: `${f.title} (${f.year}). A film.`, textQuality: 'full' as const, textHash: f.id })));
  tmp = mkdtempSync(join(tmpdir(), 'cm-tags-'));
  dir = join(tmp, 'run');
  expect(await exportRun(h.db, dir, { model: 'test-model', fixture, anchorCount: 10 })).toEqual({ films: 168, fromFixture: 4, anchors: 10, batches: 5 });
}, 60_000);

afterAll(async () => {
  await h.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('tags:export', () => {
  it('refuses an existing folder', async () => {
    await expect(exportRun(h.db, dir, { model: 'test-model', fixture })).rejects.toThrow('exists');
    await expect(exportRun(h.db, join(tmp, 'other'), { model: 'test-model', fixture })).rejects.toThrow('40 anchors need 20 batches and this run has 4');
  });

  it('writes the tagger input without a rating, sitelinks or stored axes', () => {
    const rows = readFileSync(runPaths(dir).films, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(['directors', 'genres', 'id', 'in', 'runtime', 'text', 'title', 'year']);
    expect(rows.filter((r) => r.in === 'fx').map((r) => r.id)).toEqual(FIXTURE_IDS.slice(44).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))));
    expect(JSON.stringify(rows)).not.toMatch(/"(PG|PG-13|R|G|NC-17)"/);
  });

  it('fills batch 1 and the start of batch 2 with the 48 fixture films, and adds 2 anchors to each batch', () => {
    const { plan } = readRun(dir);
    const anchors = JSON.parse(readFileSync(runPaths(dir).anchors, 'utf8')) as string[];
    const own = (n: number) => plan.batches[n - 1]!.ids.filter((id) => !plan.batches[n - 1]!.anchors.includes(id));
    expect(own(1)).toHaveLength(38);
    expect(own(1).every((id) => FIXTURE_IDS.includes(id))).toBe(true);
    expect(own(2).filter((id) => FIXTURE_IDS.includes(id))).toHaveLength(10);
    expect(plan.batches.map((b) => b.anchors)).toEqual([0, 2, 4, 6, 8].map((k) => anchors.slice(k, k + 2)));
    expect(anchors.some((id) => FIXTURE_IDS.includes(id))).toBe(false);
  });

  it('cycles the anchors with a period of 20 batches', () => {
    const anchors = Array.from({ length: 40 }, (_, k) => `A${k}`);
    const batches = planBatches([], Array.from({ length: 38 * 45 }, (_, k) => `Q${k + 1}`), anchors);
    for (let n = 0; n + 20 < batches.length; n++) {
      const window = batches.slice(n, n + 20).flatMap((b) => b.anchors);
      expect(new Set(window).size).toBe(40);
      expect(batches[n + 20]!.anchors).toEqual(batches[n]!.anchors);
    }
  });
});

describe('a tagging session', () => {
  it('gives two sessions two batches, and a session its own batch again', () => {
    const a = claimNext(dir, 'a', { now: t0 });
    const b = claimNext(dir, 'b', { now: t0 });
    expect([a, b].map((r) => (r.kind === 'batch' ? r.batch : r.kind))).toEqual([1, 2]);
    expect(claimNext(dir, 'a', { now: t0 })).toMatchObject({ kind: 'batch', batch: 1, again: true });
    expect(readJournal(dir).map((l) => [l.event, l.batch, l.session])).toEqual([
      ['start', 1, 'a'],
      ['start', 2, 'b'],
    ]);
  });

  it('accepts a good batch, rejects a broken one with its reason, and keeps the claim after a rejection', () => {
    tagBatch(1);
    expect(saveBatch(dir, 1, { now: new Date(t0.getTime() + 60_000) })).toMatchObject({ result: 'PASS', reasons: [] });
    expect(existsSync(runPaths(dir).tags(1))).toBe(true);
    expect(existsSync(runPaths(dir).claim(1))).toBe(false);
    const row = JSON.parse(readFileSync(runPaths(dir).tags(1), 'utf8').split('\n')[0]!);
    expect(row).toMatchObject({ model: 'test-model', in: expect.stringMatching(/^(p250|fx)$/), date: '2026-12-06' });

    tagBatch(2);
    const lines = readFileSync(runPaths(dir).out(2), 'utf8').split('\n');
    lines[0] = lines[0]!.replace(/ 1 0 (\d+) /, ' 1 0 19 ');
    writeFileSync(runPaths(dir).out(2), lines.join('\n'));
    expect(saveBatch(dir, 2, { now: t0 }).reasons).toEqual(['R1 schema: line 1: min_age "19" is not a whole number 0-18']);
    expect(existsSync(runPaths(dir).claim(2))).toBe(true);
    expect(readJournal(dir).filter((l) => l.event === 'save').map((l) => [l.batch, l.result, l.seconds])).toEqual([
      [1, 'PASS', 60],
      [2, 'REJECT', 0],
    ]);
  });

  it('lets another session take over a stale claim and redo the batch from scratch', () => {
    expect(claimNext(dir, 'c', { now: later })).toMatchObject({ kind: 'batch', batch: 2, attempt: 2, again: false });
    expect(existsSync(runPaths(dir).out(2))).toBe(false);
    expect(claimNext(dir, 'b', { now: later })).toMatchObject({ kind: 'batch', batch: 3 });
  });

  it('ends a session at its batch limit', () => {
    for (const n of [2]) {
      tagBatch(n);
      expect(saveBatch(dir, n, { now: later }).result).toBe('PASS');
    }
    expect(claimNext(dir, 'c', { now: later, max: 1 })).toEqual({ kind: 'full', batches: 1 });
  });

  it('reopens an accepted batch for a fresh tagging, and refuses one written in the last 3 minutes', () => {
    // The refusal compares the files' own times, so they move onto the run's clock too.
    for (const file of [runPaths(dir).out(1), runPaths(dir).tags(1)]) utimesSync(file, later, later);
    expect(() => reopenBatches(dir, [1], 'test', { now: later })).toThrow('less than 3 minutes');
    reopenBatches(dir, [1], 'a reason', { now: reopened });
    expect(existsSync(runPaths(dir).tags(1))).toBe(false);
    expect(existsSync(runPaths(dir).out(1))).toBe(false);
    expect(readdirSync(runPaths(dir).discarded).sort()).toEqual([`1-${reopened.getTime()}.out.txt`, `1-${reopened.getTime()}.tags.jsonl`]);
    expect(readJournal(dir).at(-1)).toEqual({ event: 'reopen', batch: 1, ended: reopened.toISOString(), reasons: ['a reason'], checker: 2 });
    expect(() => reopenBatches(dir, [1], 'again', { now: reopened })).toThrow('no output, accepted rows or claim');
    expect(claimNext(dir, 'e', { now: reopened })).toMatchObject({ kind: 'batch', batch: 1, attempt: 2, again: false });
  });

  it('saves a batch with moods out of order, best first', () => {
    tagBatch(1);
    const lines = readFileSync(runPaths(dir).out(1), 'utf8').split('\n');
    lines[0] = lines[0]!.replace(' cozy:0.80', ' cozy:0.70 funny:0.80');
    writeFileSync(runPaths(dir).out(1), lines.join('\n'));
    const id = lines[0]!.split(' ')[0]!;
    expect(saveBatch(dir, 1, { now: reopened })).toMatchObject({ result: 'PASS', reasons: [], flags: [`${id}: moods put best first`] });
    const row = JSON.parse(readFileSync(runPaths(dir).tags(1), 'utf8').split('\n')[0]!);
    expect(row).toMatchObject({ id, m: [['funny', 0.8], ['cozy', 0.7]] });
  });

  it('releases a batch rejected on statistics for another session, and never hands it back to the first', () => {
    expect(claimNext(dir, 'f', { now: reopened })).toMatchObject({ kind: 'batch', batch: 4 });
    tagBatch(4);
    const lazy = readFileSync(runPaths(dir).out(4), 'utf8').replace(/ \d{4} 1 0 /g, ' 3333 1 0 ');
    writeFileSync(runPaths(dir).out(4), lazy);
    expect(saveBatch(dir, 4, { now: reopened })).toMatchObject({ result: 'REJECT', kind: 'statistics' });
    expect(existsSync(runPaths(dir).claim(4))).toBe(false);
    expect(existsSync(runPaths(dir).out(4))).toBe(false);
    expect(readJournal(dir).slice(-2).map((l) => [l.event, l.batch, l.result, l.checker])).toEqual([
      ['save', 4, 'REJECT', 2],
      ['release', 4, undefined, 2],
    ]);
    expect(claimNext(dir, 'f', { now: reopened })).toMatchObject({ kind: 'batch', batch: 5 });
    expect(claimNext(dir, 'g', { now: reopened })).toMatchObject({ kind: 'batch', batch: 4, attempt: 2 });
  });
});

describe('tags:assemble', () => {
  it('refuses while a film has no accepted row, then writes the same file every time', () => {
    expect(() => assembleRun(dir, FIXTURE_IDS)).toThrow(/films have no accepted row/);
    for (const n of [3, 4, 5]) {
      if (!existsSync(runPaths(dir).claim(n))) expect(claimNext(dir, `s${n}`, { now: reopened })).toMatchObject({ batch: n });
      tagBatch(n);
      expect(saveBatch(dir, n, { now: reopened }).result).toBe('PASS');
    }
    expect(claimNext(dir, 'd', { now: reopened })).toEqual({ kind: 'done' });
    const first = assembleRun(dir, FIXTURE_IDS);
    expect(first.rows).toBe(168);
    expect(assembleRun(dir, FIXTURE_IDS).text).toBe(first.text);
    const ids = first.text.trim().split('\n').map((l) => JSON.parse(l).id as string);
    expect(ids).toEqual([...ids].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))));
    expect(() => assembleRun(dir, [...FIXTURE_IDS, 'Q900000999'])).toThrow('1 films have no accepted row (Q900000999)');
  });

  it('rechecks every accepted batch with the current checker and journals the result', () => {
    expect(recheckAccepted(dir).map((r) => [r.batch, r.result])).toEqual([1, 2, 3, 4, 5].map((n) => [n, 'PASS']));
    expect(readJournal(dir).filter((l) => l.event === 'recheck').map((l) => l.checker)).toEqual([2, 2, 2, 2, 2]);
  });
});
