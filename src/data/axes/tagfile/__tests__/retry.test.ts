import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../../db/client.ts';
import { loadFixture, readFixture } from '../../../../db/load-fixture.ts';
import { film, filmText } from '../../../../db/schema.ts';
import { modelText, wordCount } from '../../../wikipedia/text.ts';
import type { TagRow } from '../../tagfile.ts';
import { assembleRun, firstRows } from '../assemble.ts';
import { batchParts } from '../delivery.ts';
import { exportRun, readRun, runPaths, type Run } from '../export.ts';
import { appendJournal, claimNext } from '../next.ts';
import { markParts, readPart } from '../part.ts';
import { exportRetry, type RetryResult } from '../retry.ts';
import { saveBatch } from '../save.ts';
import { checkRetryInputs, secondRetryExport, validateRun } from '../validate.ts';

const fixture = readFixture();
const FIXTURE_IDS = fixture.map((f) => f.id);

// 200 films Q8000-Q8199; the even ones are plot-only in the first run. Plot section by k % 10: none (0),
// 200 words (2, whole in the stored text already), 1,500 words (4), 300-540 words (6, 8).
const FILMS = Array.from({ length: 200 }, (_, k) => ({ k, id: `Q${8000 + k}`, title: `Film ${k}`, year: 1950 + (k % 70), sitelinks: 5 * k + 1, minAge: k % 4 === 0 ? 13 : null }));
const PLOT_ONLY = FILMS.filter((f) => f.k % 2 === 0).map((f) => f.id);
const SAME_INPUT = FILMS.filter((f) => f.k % 10 === 0 || f.k % 10 === 2).map((f) => f.id);
const plotWords = (k: number): number | null => (k % 10 === 0 ? null : k % 10 === 2 ? 200 : k % 10 === 4 ? 1500 : 300 + 40 * (k % 7));
const plotText = (n: number) => Array.from({ length: n }, (_, i) => (i % 10 === 9 ? 'word.' : 'word')).join(' ');
const facts = (f: (typeof FILMS)[number]) => ({ title: f.title, year: f.year, description: null, genres: [], directors: [] });

// The second sample of the first run: four known films and five plot-only films, two of them (Q8002, a
// 200-word plot, and Q8010, no plot section) with the same input in the retry.
const SAMPLE = ['Q8001', 'Q8006', 'Q8003', 'Q8002', 'Q8008', 'Q8005', 'Q8016', 'Q8007', 'Q8010'];
const PLOT_ONLY_SAMPLE = ['Q8006', 'Q8002', 'Q8008', 'Q8016', 'Q8010'];

let h: DbHandle;
let tmp: string;
let runDir: string;
let retryDir: string;
let secondDir: string;
let secondRetryDir: string;
let exported: RetryResult;
let requests = 0;

const client = {
  stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
  async plot(title: string) {
    client.stats.requests++;
    requests++;
    const f = FILMS.find((x) => x.title === title);
    const n = f ? plotWords(f.k) : null;
    return { title, plot: n == null ? null : plotText(n), revid: 1 };
  },
};

/** Every part of a batch, read by the session that holds it. */
function readAll(dir: string, n: number, session: string) {
  const parts = batchParts(readRun(dir), n).length;
  for (let k = 1; k <= parts; k++) readPart(dir, n, k, session);
}

/**
 * Accepted rows and their journal line for every batch of a run folder without them, from per-film values;
 * in a run that delivers in parts, saved by a session that read every part.
 */
function accept(dir: string, values: (id: string) => Pick<TagRow, 't' | 'p' | 'i' | 'c' | 'known'>) {
  const run = readRun(dir);
  const session = run.plan.delivery === 'parts' ? 'acc' : undefined;
  for (const b of run.plan.batches) {
    if (existsSync(runPaths(dir).tags(b.n))) continue;
    if (session) {
      writeFileSync(runPaths(dir).claim(b.n), JSON.stringify({ batch: b.n, session, attempt: 1, started: '2026-12-03T00:00:00.000Z' }));
      readAll(dir, b.n, session);
      rmSync(runPaths(dir).claim(b.n));
    }
    const rows = b.ids.map((id) => ({ id, ...values(id), m: [], fam: 0, age: 10, in: run.films.get(id)!.in, model: run.plan.model, rubric: run.plan.rubric, date: '2026-12-03' }));
    writeFileSync(runPaths(dir).tags(b.n), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    appendJournal(dir, { event: 'save', batch: b.n, session, result: 'PASS', rows: rows.length, reasons: [], flags: [] });
  }
}

const num = (id: string) => Number(id.slice(1));
const runOneValues = (id: string) => ({ t: 1 + (num(id) % 5), p: 1 + (num(id) % 4), i: 1 + (num(id) % 3), c: 3, known: (PLOT_ONLY.includes(id) ? 0 : 1) as 0 | 1 });
const retryValues = (id: string) => ({ t: 1 + (num(id) % 3), p: 2, i: 1 + (num(id) % 5), c: 1 + (num(id) % 4), known: 1 as const });
const line = (r: Pick<TagRow, 'id' | 't' | 'p' | 'i' | 'c' | 'known' | 'fam' | 'age'>) => `${r.id} ${r.t}${r.p}${r.i}${r.c} ${r.known} ${r.fam} ${r.age}`;
const twoOff = <T extends { i: number }>(r: T): T => ({ ...r, i: r.i <= 3 ? r.i + 2 : r.i - 2 });
const writeLines = (dir: string, lines: string[]) => writeFileSync(join(dir, 'part-1.out.txt'), lines.join('\n') + '\n');
const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixture(h.db, fixture);
  await h.db.insert(film).values(FILMS.map((f) => ({ id: f.id, title: f.title, year: f.year, sitelinks: f.sitelinks, minAge: f.minAge, enwikiTitle: f.title })));
  await h.db.insert(filmText).values(
    FILMS.map((f) => {
      const n = plotWords(f.k);
      return { filmId: f.id, textEn: modelText(facts(f), null, n == null ? null : plotText(n)), textQuality: 'full' as const, textHash: f.id };
    }),
  );
  tmp = mkdtempSync(join(tmpdir(), 'cm-retry-'));
  [runDir, retryDir, secondDir, secondRetryDir] = ['run', 'retry', 'second', 'second-retry'].map((d) => join(tmp, d)) as [string, string, string, string];
  await exportRun(h.db, runDir, { model: 'test-model', fixture, anchorCount: 5, batchFilms: 20 });
  accept(runDir, runOneValues);
  // The first run's second tagger agrees on every known film and is two intensity levels off on the plot-only films.
  const first = firstRows(readRun(runDir));
  mkdirSync(secondDir);
  writeFileSync(join(secondDir, 'sample.json'), JSON.stringify(SAMPLE));
  writeLines(
    secondDir,
    SAMPLE.map((id) => line(PLOT_ONLY_SAMPLE.includes(id) ? twoOff(first.get(id)!) : first.get(id)!)),
  );
  exported = await exportRetry(h.db, retryDir, { from: readRun(runDir), client, secondDir, anchorCount: 5, sleep: async () => {} });
  markParts(retryDir);
}, 60_000);

afterAll(async () => {
  await h.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('tags:export --full-plot --only-unknown', () => {
  it('tags every plot-only film again; a film without a plot section or with a short one keeps its first-run input', () => {
    expect(exported).toMatchObject({ films: 100, identical: 40, noPlot: 20, anchors: 5, batches: 3, seed: 42 });
    expect(requests).toBe(100);
    const run = readRun(runDir);
    const retry = readRun(retryDir);
    expect([...retry.films.keys()]).toEqual(PLOT_ONLY);
    for (const id of SAME_INPUT) expect(retry.films.get(id)).toEqual({ ...run.films.get(id)!, in: 'p250' });
  });

  it('gives every other plot-only film the whole plot section, with input code pfull', () => {
    const run = readRun(runDir);
    const retry = readRun(retryDir);
    for (const f of FILMS.filter((x) => PLOT_ONLY.includes(x.id) && !SAME_INPUT.includes(x.id))) {
      const input = retry.films.get(f.id)!;
      expect(input).toEqual({ ...run.films.get(f.id)!, in: 'pfull', text: input.text });
      expect(input.text.endsWith(` ${plotText(plotWords(f.k)!)}`)).toBe(true);
      if (f.k % 10 === 4) expect(wordCount(input.text)).toBeGreaterThan(1500);
    }
  });

  it('keeps ratings out of the tagger input', () => {
    const retry = readRun(retryDir);
    const rows = readFileSync(runPaths(retryDir).films, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(['directors', 'genres', 'id', 'in', 'runtime', 'text', 'title', 'year']);
    expect(Object.values(retry.facts).some((x) => x.rating === 13)).toBe(true);
  });

  it('forms the batches of the first run: 38 films and 2 anchors, in an order fixed by the seed; no anchor is a second-sample film', async () => {
    const retry = readRun(retryDir);
    const anchors = JSON.parse(readFileSync(runPaths(retryDir).anchors, 'utf8')) as string[];
    expect(anchors).toHaveLength(5);
    expect(anchors.some((id) => SAMPLE.includes(id))).toBe(false);
    expect(retry.plan.batches.map((b) => b.anchors.length)).toEqual([2, 2, 2]);
    expect(retry.plan.batches.map((b) => b.ids.length - b.anchors.length)).toEqual([38, 38, 19]);
    const own = retry.plan.batches.flatMap((b) => b.ids.filter((id) => !b.anchors.includes(id)));
    expect(own.sort()).toEqual(PLOT_ONLY.filter((id) => !anchors.includes(id)).sort());
    expect(retry.plan.retry).toEqual({ of: runDir, seed: 42 });
    // A second export of the same data writes the same plan.
    const again = join(tmp, 'retry-again');
    await exportRetry(h.db, again, { from: readRun(runDir), client, secondDir, anchorCount: 5, sleep: async () => {} });
    markParts(again);
    expect(readFileSync(runPaths(again).plan, 'utf8')).toBe(readFileSync(runPaths(retryDir).plan, 'utf8'));
    expect(readFileSync(runPaths(again).films, 'utf8')).toBe(readFileSync(runPaths(retryDir).films, 'utf8'));
  });

  it('refuses an existing folder and a rubric that changed since the first run', async () => {
    const from = readRun(runDir);
    await expect(exportRetry(h.db, retryDir, { from, client, secondDir })).rejects.toThrow('exists');
    const changed: Run = { ...from, plan: { ...from.plan, rubric: '000000000000' } };
    await expect(exportRetry(h.db, join(tmp, 'other'), { from: changed, client, secondDir })).rejects.toThrow('the rubric changed');
  });
});

describe('the retry run', () => {
  it('releases a batch rejected on statistics to another session, and its rows carry each film input code', () => {
    const lazy = claimNext(retryDir, 'r1');
    expect(lazy).toMatchObject({ kind: 'batch', batch: 1 });
    if (lazy.kind !== 'batch') return;
    writeFileSync(runPaths(retryDir).out(1), lazy.films.map((f) => `${f.id} 3333 1 0 10`).join('\n') + '\n');
    expect(saveBatch(retryDir, 1)).toMatchObject({ result: 'REJECT', kind: 'unread' });
    readAll(retryDir, 1, 'r1');
    expect(saveBatch(retryDir, 1)).toMatchObject({ result: 'REJECT', kind: 'statistics' });
    expect(claimNext(retryDir, 'r1')).toMatchObject({ kind: 'batch', batch: 2 });
    const next = claimNext(retryDir, 'r2');
    expect(next).toMatchObject({ kind: 'batch', batch: 1 });
    if (next.kind !== 'batch') return;
    writeFileSync(runPaths(retryDir).out(1), next.films.map((f, k) => `${f.id} ${String(1 + (k % 5)).repeat(4)} 1 0 10`).join('\n') + '\n');
    // The reads of the first session do not count for the second.
    expect(saveBatch(retryDir, 1)).toMatchObject({ result: 'REJECT', kind: 'unread' });
    readAll(retryDir, 1, 'r2');
    expect(saveBatch(retryDir, 1).result).toBe('PASS');
    const retry = readRun(retryDir);
    const rows = readFileSync(runPaths(retryDir).tags(1), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as TagRow);
    for (const r of rows) expect(r.in).toBe(retry.films.get(r.id)!.in);
    expect(new Set(rows.map((r) => r.in))).toEqual(new Set(['p250', 'pfull']));
    rmSync(runPaths(retryDir).claim(2));
  });

  it('assembles with the retry row for every plot-only film, those with the same input included, and refuses while the retry is open', () => {
    expect(() => assembleRun(runDir, FIXTURE_IDS, retryDir)).toThrow(/retry films have no accepted retry row/);
    accept(retryDir, retryValues);
    const rows = new Map(
      assembleRun(runDir, FIXTURE_IDS, retryDir)
        .text.trim()
        .split('\n')
        .map((l) => JSON.parse(l) as TagRow)
        .map((r) => [r.id, r]),
    );
    const retried = firstRows(readRun(retryDir));
    for (const id of PLOT_ONLY) expect(rows.get(id)).toEqual(retried.get(id));
    for (const id of ['Q8000', 'Q8002']) expect(rows.get(id)).toMatchObject({ known: 1, in: 'p250' });
    expect(rows.get('Q8001')).toMatchObject({ ...runOneValues('Q8001'), in: 'p250' });
  });

  it('writes the second tagger every plot-only sample film with exactly the retry input, and checks that by hash', () => {
    const retry = readRun(retryDir);
    const r = secondRetryExport(readRun(runDir), retry, secondDir, secondRetryDir);
    expect(r).toMatchObject({ films: 5 });
    expect(r.words).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(secondRetryDir, 'sample.json'), 'utf8'))).toEqual(PLOT_ONLY_SAMPLE);
    const part = readFileSync(join(secondRetryDir, 'part-1.txt'), 'utf8');
    for (const id of PLOT_ONLY_SAMPLE) expect(part).toContain(`=== ${id}\nTitle: ${retry.films.get(id)!.title}`);
    for (const id of PLOT_ONLY_SAMPLE) expect(part).toContain(`\nText: ${retry.films.get(id)!.text}\n`);
    expect(checkRetryInputs(readRun(runDir), retry, secondDir, secondRetryDir)).toEqual({ films: 5, differ: [] });
    // One changed word in one film's text, and one film at the end of the part with an extra space.
    const changed = part.replace(`\nText: ${retry.films.get('Q8008')!.text}\n`, `\nText: ${retry.films.get('Q8008')!.text} word\n`).replace(/\n$/, ' \n');
    writeFileSync(join(secondRetryDir, 'part-1.txt'), changed);
    expect(checkRetryInputs(readRun(runDir), retry, secondDir, secondRetryDir)).toEqual({ films: 5, differ: ['Q8008', 'Q8010'] });
    writeFileSync(join(secondRetryDir, 'part-1.txt'), part);
  });
});

describe('tags:validate with the retry', () => {
  const retried = () => firstRows(readRun(retryDir));
  const validate = () => validateRun(readRun(runDir), { db: h.db, second: secondDir, retry: readRun(retryDir), secondRetry: secondRetryDir });

  it('starts the report with the hashes of what it scores, replaces every plot-only row and line, and gives GO on the merged data', async () => {
    writeLines(
      secondRetryDir,
      PLOT_ONLY_SAMPLE.map((id) => line(retried().get(id)!)),
    );
    const lines = await validate();
    const rows = [...retried().values()].sort((a, b) => num(a.id) - num(b.id));
    expect(lines.slice(0, 2)).toEqual([
      `retry freeze: retry rows sha256 ${sha256(rows.map((r) => JSON.stringify(r)).join('\n') + '\n')} (100 films, 3 batches accepted)`,
      `retry freeze: second tagger part-1.out.txt sha256 ${sha256(readFileSync(join(secondRetryDir, 'part-1.out.txt')))}`,
    ]);
    expect(lines).toContain('layer 1 retry films: 100 of 100 plot-only films tagged again; 60 with the whole plot section, 40 with their first-run input');
    expect(lines).toContain('layer 1 retry statistics rejects: R3 drift 0 (0 by the pooled check of batches 1-10), R4 laziness 1');
    expect(lines).toContain('layer 1 retry delivery: 3 of 3 accepted batches have a complete read record');
    expect(lines).toContain('first run layer 3 strata: known 1 passes, known 0 fails');
    expect(lines).toContain('first run layer 3 i two or more: 55.6% (5 of 9) FAIL');
    expect(lines).toContain('layer 3 i two or more: 0.0% (0 of 9) OK');
    expect(lines.some((l) => l.startsWith('layer 1 retry accepted batches: ') && l.endsWith(' OK'))).toBe(true);
    expect(lines.some((l) => l.startsWith('layer 2 retry anchors (report only): within one '))).toBe(true);
    // Q8002 and Q8010 on their first-run rows and lines: two of nine films two intensity levels apart.
    const sensitivity = lines.find((l) => l.startsWith('layer 3 sensitivity (report only, the 2 identical-input sample films on their first-run rows and lines): fails '));
    expect(sensitivity).toContain('i two or more 22.2% (2 of 9)');
    expect(lines.at(-1)).toBe('validation: GO');
  });

  it('keeps the first-run strata and offers no second retry', async () => {
    const without = await validateRun(readRun(runDir), { db: h.db, second: secondDir });
    expect(without).toContain('layer 3 strata: known 1 passes, known 0 fails; plot-only retry applies');
    expect(without).toContain('layer 3 i two or more: 55.6% FAIL');
    // The retry tagged Q8006 known 1; its stratum stays plot-only, where the disagreement lands.
    writeLines(
      secondRetryDir,
      PLOT_ONLY_SAMPLE.map((id) => line(id === 'Q8006' ? twoOff(retried().get(id)!) : retried().get(id)!)),
    );
    const lines = await validate();
    expect(retried().get('Q8006')!.known).toBe(1);
    expect(lines).toContain('layer 3 strata: known 1 passes, known 0 fails; plot-only retry already used (one retry)');
    expect(lines).toContain('layer 3 i two or more: 11.1% (1 of 9) FAIL');
    expect(lines.some((l) => l.includes('retry applies'))).toBe(false);
    expect(lines.at(-1)).toMatch(/^validation: NO-GO \(.*layer 3 i two or more/);
  });

  it('refuses to score before both outputs are complete', async () => {
    await expect(validateRun(readRun(runDir), { db: h.db, second: secondDir, retry: readRun(retryDir) })).rejects.toThrow('--second-retry');
    const tags = runPaths(retryDir).tags(2);
    renameSync(tags, `${tags}.away`);
    await expect(validate()).rejects.toThrow('1 of 3 retry batches have no accepted output (2)');
    renameSync(`${tags}.away`, tags);
    // Batch 3 saved again by a session that read none of its parts: void, and the retry is not scored.
    const journal = readFileSync(runPaths(retryDir).journal, 'utf8');
    appendJournal(retryDir, { event: 'save', batch: 3, session: 'late', result: 'PASS', reasons: [], flags: [] });
    await expect(validate()).rejects.toThrow('1 of 3 retry batches are accepted without a complete read record (3); they are void');
    writeFileSync(runPaths(retryDir).journal, journal);
    const out = join(secondRetryDir, 'part-1.out.txt');
    const lines = readFileSync(out, 'utf8');
    writeFileSync(out, lines.split('\n').slice(0, 4).join('\n') + '\n');
    await expect(validate()).rejects.toThrow('the lines do not match');
    rmSync(out);
    await expect(validate()).rejects.toThrow(`no ${out}`);
    // A second-tagger retry folder that drops a film.
    writeFileSync(join(secondRetryDir, 'sample.json'), JSON.stringify(PLOT_ONLY_SAMPLE.slice(0, 4)));
    writeFileSync(out, lines.split('\n').slice(0, 4).join('\n') + '\n');
    await expect(validate()).rejects.toThrow('must hold the 5 plot-only sample films');
  });
});
