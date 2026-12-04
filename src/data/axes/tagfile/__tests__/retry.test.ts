import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../../db/client.ts';
import { loadFixture, readFixture } from '../../../../db/load-fixture.ts';
import { film, filmText } from '../../../../db/schema.ts';
import { modelText, wordCount } from '../../../wikipedia/text.ts';
import type { TagRow } from '../../tagfile.ts';
import { assembleRun, firstRows } from '../assemble.ts';
import { exportRun, inputWords, planBatches, readRun, runPaths, type Run } from '../export.ts';
import { appendJournal, claimNext } from '../next.ts';
import { exportRetry, RETRY_WORD_CAP, type RetryResult } from '../retry.ts';
import { saveBatch } from '../save.ts';
import { secondRetryExport, validateRun } from '../validate.ts';

const fixture = readFixture();
const FIXTURE_IDS = fixture.map((f) => f.id);
const BUDGET = 4000;

// 60 films Q8000-Q8059; the even ones are plot-only in the first run. Plot section by k % 10: none (0),
// 200 words (2, whole in the stored text already), 1,500 words (4, cut at the cap), 300-540 words (6, 8).
const FILMS = Array.from({ length: 60 }, (_, k) => ({ k, id: `Q${8000 + k}`, title: `Film ${k}`, year: 1950 + k, sitelinks: 5 * k + 1, minAge: k % 4 === 0 ? 13 : null }));
const PLOT_ONLY = new Set(FILMS.filter((f) => f.k % 2 === 0).map((f) => f.id));
const plotWords = (k: number): number | null => (k % 10 === 0 ? null : k % 10 === 2 ? 200 : k % 10 === 4 ? 1500 : 300 + 40 * (k % 7));
const plotText = (n: number) => Array.from({ length: n }, (_, i) => (i % 10 === 9 ? 'word.' : 'word')).join(' ');
const facts = (f: (typeof FILMS)[number]) => ({ title: f.title, year: f.year, description: null, genres: [], directors: [] });

// The second sample of the first run: four known films, three plot-only films the retry re-tags and one it keeps.
const SAMPLE = ['Q8001', 'Q8006', 'Q8003', 'Q8002', 'Q8008', 'Q8005', 'Q8016', 'Q8007'];
const RETRIED_SAMPLE = ['Q8006', 'Q8008', 'Q8016'];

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

/** Accepted rows and their journal line for every batch of a run folder without them, from per-film values. */
function accept(dir: string, values: (id: string) => Pick<TagRow, 't' | 'p' | 'i' | 'c' | 'known'>) {
  const run = readRun(dir);
  for (const b of run.plan.batches) {
    if (existsSync(runPaths(dir).tags(b.n))) continue;
    const rows = b.ids.map((id) => ({ id, ...values(id), m: [], fam: 0, age: 10, in: run.films.get(id)!.in, model: run.plan.model, rubric: run.plan.rubric, date: '2026-12-03' }));
    writeFileSync(runPaths(dir).tags(b.n), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    appendJournal(dir, { event: 'save', batch: b.n, result: 'PASS', rows: rows.length, reasons: [], flags: [] });
  }
}

const num = (id: string) => Number(id.slice(1));
const runOneValues = (id: string) => ({ t: 1 + (num(id) % 5), p: 1 + (num(id) % 4), i: 1 + (num(id) % 3), c: 3, known: (PLOT_ONLY.has(id) ? 0 : 1) as 0 | 1 });
const line = (r: Pick<TagRow, 'id' | 't' | 'p' | 'i' | 'c' | 'known' | 'fam' | 'age'>) => `${r.id} ${r.t}${r.p}${r.i}${r.c} ${r.known} ${r.fam} ${r.age}`;
const writeLines = (dir: string, lines: string[]) => writeFileSync(join(dir, 'part-1.out.txt'), lines.join('\n') + '\n');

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
    SAMPLE.map((id) => {
      const r = first.get(id)!;
      return line(RETRIED_SAMPLE.includes(id) ? { ...r, i: r.i <= 3 ? r.i + 2 : r.i - 2 } : r);
    }),
  );
  exported = await exportRetry(h.db, retryDir, { from: readRun(runDir), client, secondDir, anchorCount: 5, batchWords: BUDGET, sleep: async () => {} });
}, 60_000);

afterAll(async () => {
  await h.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('tags:export --full-plot --only-unknown', () => {
  it('re-exports the plot-only films whose plot section is longer than the stored text, and keeps the others', () => {
    expect(exported).toMatchObject({ unknown: 30, reExported: 18, noPlot: 6, notLonger: 6, capped: 6, anchors: 5, batchWords: BUDGET });
    const retry = readRun(retryDir);
    const want = FILMS.filter((f) => PLOT_ONLY.has(f.id) && [4, 6, 8].includes(f.k % 10)).map((f) => f.id);
    expect([...retry.films.keys()]).toEqual(want);
    expect(requests).toBe(30);
  });

  it('gives a re-exported film the full plot section up to the cap, with input code pfull', () => {
    const retry = readRun(retryDir);
    for (const f of FILMS.filter((x) => retry.films.has(x.id))) {
      const input = retry.films.get(f.id)!;
      expect(input.in).toBe('pfull');
      expect(input.text).toBe(modelText(facts(f), null, plotText(plotWords(f.k)!), RETRY_WORD_CAP));
      if (f.k % 10 === 4) expect(wordCount(input.text)).toBeLessThanOrEqual(RETRY_WORD_CAP + 3);
      else expect(input.text.endsWith(plotText(plotWords(f.k)!))).toBe(true);
    }
  });

  it('keeps ratings out of the tagger input', () => {
    const retry = readRun(retryDir);
    const rows = readFileSync(runPaths(retryDir).films, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(['directors', 'genres', 'id', 'in', 'runtime', 'text', 'title', 'year']);
    expect(Object.values(retry.facts).some((x) => x.rating === 13)).toBe(true);
  });

  it('holds 2 anchors and at most the word budget in every batch; no anchor is a second-sample film', () => {
    const retry = readRun(retryDir);
    const anchors = JSON.parse(readFileSync(runPaths(retryDir).anchors, 'utf8')) as string[];
    expect(anchors).toHaveLength(5);
    expect(anchors.some((id) => SAMPLE.includes(id))).toBe(false);
    for (const b of retry.plan.batches) {
      expect(b.anchors).toHaveLength(2);
      expect(b.ids.reduce((s, id) => s + inputWords(retry.films.get(id)!), 0)).toBeLessThanOrEqual(BUDGET);
    }
    const own = retry.plan.batches.flatMap((b) => b.ids.filter((id) => !b.anchors.includes(id)));
    expect(own.sort()).toEqual([...retry.films.keys()].filter((id) => !anchors.includes(id)).sort());
    expect(retry.plan.retry).toEqual({ of: runDir, wordCap: RETRY_WORD_CAP, batchWords: BUDGET });
  });

  it('sizes batches by words: as many films as fit the budget next to the anchors', () => {
    const words = new Map([...Array.from({ length: 10 }, (_, k) => [`Q${k + 1}`, 100] as const), ['A1', 50], ['A2', 50]]);
    const batches = planBatches([], [...words.keys()].filter((id) => !id.startsWith('A')), ['A1', 'A2'], { words, budget: 500 });
    expect(batches.map((b) => b.ids.length - b.anchors.length)).toEqual([4, 4, 2]);
  });

  it('refuses an existing folder and a rubric that changed since the first run', async () => {
    const from = readRun(runDir);
    await expect(exportRetry(h.db, retryDir, { from, client, secondDir })).rejects.toThrow('exists');
    const changed: Run = { ...from, plan: { ...from.plan, rubric: '000000000000' } };
    await expect(exportRetry(h.db, join(tmp, 'other'), { from: changed, client, secondDir })).rejects.toThrow('the rubric changed');
  });
});

describe('the retry run', () => {
  it('claims and saves a retry batch like the first run, and its rows carry pfull', () => {
    const next = claimNext(retryDir, 'r1');
    expect(next).toMatchObject({ kind: 'batch', batch: 1 });
    if (next.kind !== 'batch') return;
    expect(Object.keys(next.films[0]!).sort()).toEqual(['directors', 'genres', 'id', 'in', 'runtime', 'text', 'title', 'year']);
    const out = next.films.map((f, k) => `${f.id} ${String(1 + (k % 5)).repeat(4)} 1 0 10`);
    writeFileSync(runPaths(retryDir).out(1), out.join('\n') + '\n');
    expect(saveBatch(retryDir, 1).result).toBe('PASS');
    const rows = readFileSync(runPaths(retryDir).tags(1), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as TagRow);
    expect(rows.every((r) => r.in === 'pfull' && r.model === 'test-model')).toBe(true);
  });

  it('assembles with the retry row for every re-tagged film, and refuses while the retry is open', () => {
    expect(() => assembleRun(runDir, FIXTURE_IDS, retryDir)).toThrow(/re-exported films have no accepted retry row/);
    accept(retryDir, (id) => ({ t: 1 + (num(id) % 3), p: 2, i: 1 + (num(id) % 5), c: 1 + (num(id) % 4), known: 1 }));
    const rows = new Map(
      assembleRun(runDir, FIXTURE_IDS, retryDir)
        .text.trim()
        .split('\n')
        .map((l) => JSON.parse(l) as TagRow)
        .map((r) => [r.id, r]),
    );
    const retried = firstRows(readRun(retryDir));
    for (const id of readRun(retryDir).films.keys()) expect(rows.get(id)).toEqual(retried.get(id));
    for (const id of ['Q8000', 'Q8002', 'Q8001']) expect(rows.get(id)).toMatchObject({ ...runOneValues(id), in: 'p250' });
  });

  it('writes the second tagger the same input for the plot-only sample films the retry re-tagged', () => {
    const retry = readRun(retryDir);
    const r = secondRetryExport(readRun(runDir), retry, secondDir, secondRetryDir);
    expect(r).toMatchObject({ films: 3, kept: 1 });
    expect(r.words).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(secondRetryDir, 'sample.json'), 'utf8'))).toEqual(RETRIED_SAMPLE);
    const part = readFileSync(join(secondRetryDir, 'part-1.txt'), 'utf8');
    for (const id of RETRIED_SAMPLE) expect(part).toContain(`=== ${id}\nTitle: ${retry.films.get(id)!.title}`);
    for (const id of RETRIED_SAMPLE) expect(part).toContain(`\nText: ${retry.films.get(id)!.text}\n`);
    expect(part).not.toContain('=== Q8002');
  });
});

describe('tags:validate with the retry', () => {
  const retried = () => firstRows(readRun(retryDir));

  it('replaces the re-tagged rows and lines, lists the first run for the record, and gives GO on the merged data', async () => {
    writeLines(
      secondRetryDir,
      RETRIED_SAMPLE.map((id) => line(retried().get(id)!)),
    );
    const lines = await validateRun(readRun(runDir), { db: h.db, second: secondDir, retry: readRun(retryDir), secondRetry: secondRetryDir });
    expect(lines).toContain('first run layer 3 strata: known 1 passes, known 0 fails');
    expect(lines).toContain('first run layer 3 i two or more: 37.5% FAIL');
    expect(lines).toContain('layer 3 i two or more: 0.0% OK');
    expect(lines.some((l) => l.startsWith('layer 1 retry accepted batches: ') && l.endsWith(' OK'))).toBe(true);
    expect(lines.some((l) => l.startsWith('layer 2 retry anchors (report only): within one '))).toBe(true);
    expect(lines.at(-1)).toBe('validation: GO');
  });

  it('keeps the first-run strata and offers no second retry', async () => {
    const without = await validateRun(readRun(runDir), { db: h.db, second: secondDir });
    expect(without).toContain('layer 3 strata: known 1 passes, known 0 fails; plot-only retry applies');
    // The retry tagged Q8006 known 1; its stratum stays plot-only, where the disagreement lands.
    writeLines(
      secondRetryDir,
      RETRIED_SAMPLE.map((id) => {
        const r = retried().get(id)!;
        return line(id === 'Q8006' ? { ...r, i: r.i <= 3 ? r.i + 2 : r.i - 2 } : r);
      }),
    );
    const lines = await validateRun(readRun(runDir), { db: h.db, second: secondDir, retry: readRun(retryDir), secondRetry: secondRetryDir });
    expect(retried().get('Q8006')!.known).toBe(1);
    expect(lines).toContain('layer 3 strata: known 1 passes, known 0 fails; plot-only retry already used (one retry)');
    expect(lines.some((l) => l.includes('retry applies'))).toBe(false);
    expect(lines.at(-1)).toMatch(/^validation: NO-GO \(.*layer 3 i two or more/);
  });

  it('refuses the retry without the second tagger retry, and a second retry of other films', async () => {
    await expect(validateRun(readRun(runDir), { db: h.db, second: secondDir, retry: readRun(retryDir) })).rejects.toThrow('--second-retry');
    writeFileSync(join(secondRetryDir, 'sample.json'), JSON.stringify(RETRIED_SAMPLE.slice(0, 2)));
    writeLines(
      secondRetryDir,
      RETRIED_SAMPLE.slice(0, 2).map((id) => line(retried().get(id)!)),
    );
    await expect(validateRun(readRun(runDir), { db: h.db, second: secondDir, retry: readRun(retryDir), secondRetry: secondRetryDir })).rejects.toThrow('must hold the 3 plot-only sample films');
  });
});
