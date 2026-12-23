import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../../db/client.ts';
import { film, filmText } from '../../../../db/schema.ts';
import { parseTagFile, type TagRow } from '../../tagfile.ts';
import { readRun, rubricSha, runPaths, type Run } from '../export.ts';
import { claimNext } from '../next.ts';
import { saveBatch } from '../save.ts';
import { committedText, dealBatches, exportUntagged, mergeCheck, mergeRun, readUntagged, secondUntaggedExport, untaggedSize } from '../untagged.ts';
import { readSecond } from '../validate.ts';

const now = new Date('2026-12-22T10:00:00Z');
const NEW = 300;
/** Ids far above every committed one. */
const newId = (k: number) => `Q${900_000_000 + k}`;
const oldId = (k: number) => `Q${800_000_000 + k}`;
const level = (id: string) => (Number(id.slice(1)) % 5) + 1;

/** Committed rows of the test catalogue; the last 20 are not comparable (another input or another rubric). */
const committed: TagRow[] = Array.from({ length: 200 }, (_, k) => {
  const l = level(oldId(k));
  return { id: oldId(k), t: l, p: l, i: l, c: l, m: [], fam: 0, age: 13, known: 1, in: k >= 190 ? 'pfull' : 'p250', model: 'first-model', rubric: k >= 180 && k < 190 ? '000000000000' : rubricSha(), date: '2026-12-04' };
});

let h: DbHandle;
let tmp: string;
beforeAll(async () => {
  h = await openDb('memory:');
  const films = [...committed.map((r) => r.id), ...Array.from({ length: NEW }, (_, k) => newId(k))].map((id, k) => ({ id, title: `Film ${id}`, year: 2000, sitelinks: k }));
  await h.db.insert(film).values(films);
  await h.db.insert(filmText).values(films.map((f) => ({ filmId: f.id, textEn: `${f.title}. A film.`, textQuality: 'full' as const, textHash: f.id })));
  tmp = mkdtempSync(join(tmpdir(), 'cm-new-films-'));
}, 60_000);
afterAll(async () => {
  await h.close();
  rmSync(tmp, { recursive: true, force: true });
});

const anchorsOf = (run: Run) => run.plan.batches.flatMap((b) => b.anchors);
/** A run of the first `count` new films: the others count as committed. */
async function exported(name: string, count: number): Promise<Run> {
  const rest = Array.from({ length: NEW - count }, (_, k) => ({ ...committed[0]!, id: newId(count + k), in: 'pfull' as const }));
  const dir = join(tmp, name);
  await exportUntagged(h.db, dir, { model: 'new-model', committed: [...committed, ...rest] });
  return readUntagged(dir);
}
/** Tags and saves the next batch; `answers` gives `<axis level> <family> <age>` of single films. */
function tagNext(run: Run, answers: Record<string, readonly [level: number, fam: 0 | 1, age: number]> = {}) {
  const next = claimNext(run.dir, 's', { now });
  if (next.kind !== 'batch') throw new Error(next.kind);
  const lines = next.films.map(({ id }) => {
    const [l, fam, age] = answers[id] ?? [level(id), 0, 13];
    return `${id} ${l}${l}${l}${l} 1 ${fam} ${age}`;
  });
  writeFileSync(runPaths(run.dir).out(next.batch), lines.join('\n') + '\n');
  expect(saveBatch(run.dir, next.batch, { now })).toMatchObject({ result: 'PASS' });
}

describe('tags:export --untagged', () => {
  it('holds only the films without a committed row, and all 40 anchors for 300 films', async () => {
    const run = await exported('large', NEW);
    const anchors = anchorsOf(run);
    expect(new Set(anchors).size).toBe(40);
    // Comparable committed rows only: the same rubric and the same kind of input.
    expect(anchors.every((id) => committed.slice(0, 180).some((r) => r.id === id))).toBe(true);
    const ids = run.plan.batches.flatMap((b) => b.ids);
    expect(ids).toHaveLength(NEW + 40);
    expect(new Set(ids)).toEqual(new Set([...Array.from({ length: NEW }, (_, k) => newId(k)), ...anchors]));
    expect(new Set(run.films.keys())).toEqual(new Set(ids));
    expect(run.plan.batches.map((b) => b.anchors.length).sort()).toEqual([4, 4, 4, 4, 4, 5, 5, 5, 5]);
  });

  it('holds 10 anchors for 20 films and does not refuse', async () => {
    const run = await exported('small', 20);
    expect(run.plan.batches).toHaveLength(1);
    expect(anchorsOf(run)).toHaveLength(10);
    expect(run.films.size).toBe(30);
  });

  it('keeps every batch within 40 films and 10 anchors, for any number of films', () => {
    for (let films = 1; films <= 400; films++) {
      const size = untaggedSize(films);
      const batches = dealBatches(Array.from({ length: films }, (_, k) => newId(k)), committed.slice(0, size.anchors).map((r) => r.id), size.batches);
      const sizes = batches.map((b) => b.ids.length);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(40);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      expect(Math.max(...batches.map((b) => b.anchors.length))).toBeLessThanOrEqual(10);
      expect(sizes.reduce((s, n) => s + n, 0)).toBe(films + size.anchors);
    }
  });

  it('refuses when every film has a row', async () => {
    await expect(exported('none', 0)).rejects.toThrow('nothing to tag');
  });
});

describe('tags:assemble --merge', () => {
  it('refuses while a new film has no accepted row or a kids-relevant one no second rating, then only adds lines', async () => {
    const run = await exported('merge', 20);
    const before = committedText();
    expect(() => mergeRun(run, before, [])).toThrow('20 new films have no accepted row');
    expect(() => secondUntaggedExport(run, join(tmp, 'early'))).toThrow('20 new films have no accepted row');

    // Kids-relevant by the first tagger: an age up to 12, or a family film at any age. The other films have age 13.
    tagNext(run, { [newId(0)]: [1, 1, 8], [newId(1)]: [2, 0, 12], [newId(2)]: [3, 1, 11], [newId(3)]: [4, 1, 14] });
    expect(() => mergeRun(run, before, [])).toThrow(`4 kids-relevant films have no second rating (${[0, 1, 2, 3].map(newId).join(' ')})`);

    const second = join(tmp, 'second');
    expect(secondUntaggedExport(run, second)).toEqual({ films: 4, parts: 1 });
    const sample = JSON.parse(readFileSync(join(second, 'sample.json'), 'utf8')) as string[];
    expect([...sample].sort()).toEqual([0, 1, 2, 3].map(newId));
    const answers: Record<string, string> = { [newId(0)]: '1 11', [newId(1)]: '0 7', [newId(2)]: '0 11', [newId(3)]: '1 9' };
    writeFileSync(join(second, 'part-1.out.txt'), sample.map((id) => `${id} 5555 1 ${answers[id]}`).join('\n') + '\n');
    const rated = readSecond(second);
    expect(() => mergeRun(run, before, rated.slice(1))).toThrow('1 kids-relevant films have no second rating');

    const { text, added, secondRated } = mergeRun(run, before, rated);
    expect([added, secondRated]).toEqual([20, 4]);
    // The real tag file: its bytes stay, and the new ids, all higher, follow.
    expect(text.startsWith(before)).toBe(true);
    const rows = parseTagFile(text.slice(before.length));
    expect(rows.map((r) => r.id)).toEqual(Array.from({ length: 20 }, (_, k) => newId(k)));
    expect(rows.slice(0, 5).map((r) => [r.t, r.fam, r.age])).toEqual([[1, 1, 11], [2, 0, 12], [3, 0, 11], [4, 1, 14], [level(newId(4)), 0, 13]]);
    expect(() => mergeRun(run, text, rated)).toThrow('20 films of the run have a committed row already');
  });

  it('puts a new row between committed lines and keeps their bytes, whatever their spacing', async () => {
    const run = await exported('between', 1);
    tagNext(run);
    const lines = [`{ "id": "Q5" }`, `{"id":"Q999999999"}`];
    const out = mergeRun(run, lines.join('\n') + '\n', []).text.split('\n');
    expect([out[0], out[2], out[3]]).toEqual([...lines, '']);
    expect(JSON.parse(out[1]!)).toMatchObject({ id: newId(0), model: 'new-model', date: '2026-12-22' });
  });

  it('refuses a folder of another kind', async () => {
    const run = await exported('kind', 1);
    writeFileSync(runPaths(run.dir).plan, JSON.stringify({ ...run.plan, untagged: undefined }));
    expect(readRun(run.dir).plan.untagged).toBeUndefined();
    expect(() => readUntagged(run.dir)).toThrow('is not a run of the films without a committed row');
  });
});

describe('tags:validate --merge-check', () => {
  it('is GO when the anchors agree with their committed rows, and NO-GO before the batch is accepted', async () => {
    const run = await exported('go', 20);
    expect(mergeCheck(run, committed).at(-1)).toMatch(/^validation: NO-GO \(merge check accepted batches; /);
    tagNext(run);
    const lines = mergeCheck(run, committed);
    expect(lines).toContain('merge check anchors within one: 100.0% of 40 pairs OK');
    expect(lines.at(-1)).toBe('validation: GO');
  });

  it('scores the anchors against the committed rows, not against each other', async () => {
    const run = await exported('no-go', 20);
    // One of 10 anchors two levels off: 90% within one level, under the 95% limit; 90% exact, over the 70% limit.
    const id = anchorsOf(run)[0]!;
    tagNext(run, { [id]: [level(id) > 2 ? level(id) - 2 : level(id) + 2, 0, 13] });
    const lines = mergeCheck(run, committed);
    expect(lines).toContain('merge check anchors within one: 90.0% of 40 pairs FAIL');
    expect(lines).toContain('merge check anchors exact: 90.0% OK');
    expect(lines.at(-1)).toBe('validation: NO-GO (merge check anchors within one)');
  });
});
