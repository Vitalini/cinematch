import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkBatch, parseLine, type CheckFacts, type TagLine } from '../check.ts';
import { rubricSha } from '../export.ts';
import { RUBRIC_FILE, rubricAnchors, SMOKE_ALARM } from '../lists.ts';

describe('the rubric', () => {
  const text = readFileSync(RUBRIC_FILE, 'utf8');

  it('has an anchor film for every level of every axis', () => {
    const anchors = rubricAnchors(text);
    expect(anchors).toHaveLength(19);
    for (const axis of ['tone', 'pace', 'intensity', 'complexity'] as const) {
      expect(new Set(anchors.map((a) => a[axis]))).toEqual(new Set([1, 2, 3, 4, 5]));
    }
  });

  it('names no smoke-alarm film', () => {
    const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const [title] of SMOKE_ALARM) expect(text).not.toMatch(new RegExp(`(^|[^\\w])${escape(title)}([^\\w]|$)`, 'i'));
  });

  it('is identified by the first 12 hex digits of its SHA-256', () => {
    expect(rubricSha(text)).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('the compact line', () => {
  it('parses the format example', () => {
    expect(parseLine('Q1 3243 1 0 16 dark_gritty:0.90 tense:0.80')).toEqual({
      id: 'Q1', t: 3, p: 2, i: 4, c: 3, known: 1, fam: 0, age: 16, m: [['dark_gritty', 0.9], ['tense', 0.8]], reordered: false,
    });
    expect(parseLine('Q2 1111 0 1 0').m).toEqual([]);
  });

  it('puts moods best first, ties in the order of the mood list', () => {
    expect(parseLine('Q1 3243 1 0 12 tense:0.80 cozy:0.70 funny:0.80')).toMatchObject({ m: [['funny', 0.8], ['tense', 0.8], ['cozy', 0.7]], reordered: true });
    expect(parseLine('Q1 3243 1 0 12 tense:0.80 funny:0.80')).toMatchObject({ m: [['funny', 0.8], ['tense', 0.8]], reordered: false });
  });

  it.each([
    ['Q1 3243 1 0 19', 'min_age'],
    ['Q1 3263 1 0 12', 'axes'],
    ['Q1 324 1 0 12', 'axes'],
    ['Q1 3243 2 0 12', 'known'],
    ['Q1 3243 1 0 12 cozy:0.9', 'two decimals'],
    ['Q1 3243 1 0 12 cozy:0.55', 'outside'],
    ['Q1 3243 1 0 12 sleepy:0.80', 'not a mood id'],
    ['Q1 3243 1 0 12 cozy:0.80 cozy:0.70', 'twice'],
    ['Q1 3243 1 0 12 cozy:0.90 funny:0.80 epic:0.70 tense:0.60', 'at most 3'],
    ['Q1 3243 1 0 12 a nice film', 'mood'],
  ])('rejects %s', (line, reason) => {
    expect(() => parseLine(line)).toThrow(reason);
  });
});

/** A good batch of ten: every axis uses levels 1-5 twice; ages at the rating age, or 10 when unrated. */
const ids = Array.from({ length: 10 }, (_, k) => `Q${k + 1}`);
const facts: Record<string, CheckFacts> = Object.fromEntries(ids.map((id, k) => [id, { rating: k < 3 ? 13 : null, genres: ['drama'] }]));
const line = (id: string, k: number, over: Partial<{ axes: string; fam: number; age: number }> = {}) => {
  const level = (k % 5) + 1;
  return `${id} ${over.axes ?? `${level}${level}${level}${level}`} 1 ${over.fam ?? 0} ${over.age ?? facts[id]!.rating ?? 10} cozy:0.80`;
};
const good = ids.map((id, k) => line(id, k)).join('\n') + '\n';
const check = (text: string, over: Partial<Parameters<typeof checkBatch>[0]> = {}) => checkBatch({ ids, anchors: new Set(), text, facts, reference: null, ...over });
const reference: TagLine[] = ids.map((id, k) => parseLine(line(id, k)));

describe('the checker', () => {
  it('passes a good batch', () => {
    expect(check(good)).toMatchObject({ result: 'PASS', kind: null, reasons: [], flags: [] });
    expect(check(good, { reference })).toMatchObject({ result: 'PASS' });
  });

  it('R1 rejects a line out of the schema', () => {
    const r = check(good.replace('Q4 4444 1 0 10', 'Q4 4444 1 0 19'));
    expect(r).toMatchObject({ result: 'REJECT', kind: 'structure' });
    expect(r.reasons).toEqual(['R1 schema: line 4: min_age "19" is not a whole number 0-18']);
  });

  it('R2 rejects a missing film and a changed order', () => {
    expect(check(good.split('\n').slice(1).join('\n')).reasons[0]).toMatch(/^R2 coverage: 9 lines for 10 films; missing Q1/);
    const swapped = good.split('\n');
    [swapped[0], swapped[1]] = [swapped[1]!, swapped[0]!];
    expect(check(swapped.join('\n')).reasons[0]).toMatch(/order differs/);
  });

  it('R3 rejects a batch whose axis mean drifts from the accepted rows', () => {
    const darker = ids.map((id, k) => line(id, k, { axes: `${Math.min(5, (k % 5) + 2)}${(k % 5) + 1}${(k % 5) + 1}${(k % 5) + 1}` })).join('\n');
    // Tone mean 3.8 against 3.0: drift 0.8.
    expect(check(darker, { reference })).toMatchObject({ kind: 'statistics', reasons: ['R3 drift: tone mean 3.80 is more than 0.6 from 3.00 (all accepted rows)'] });
    // Batches 1-10 have no drift check at save time.
    expect(check(darker, { reference: null }).result).toBe('PASS');
  });

  it('R4 rejects lazy tagging: one level for most films, or fewer than three levels', () => {
    const flat = ids.map((id, k) => line(id, k, { axes: `${k < 8 ? 3 : 4}${(k % 5) + 1}${(k % 5) + 1}${(k % 5) + 1}` })).join('\n');
    expect(check(flat)).toMatchObject({ kind: 'statistics', reasons: ['R4 laziness: tone uses one level for 8 of 10 films', 'R4 laziness: tone uses 2 levels, at least 3'] });
  });

  it('R5 never rejects: three films aged far below their hidden ratings are a flag', () => {
    const young = ids.map((id, k) => line(id, k, k < 3 ? { age: 8 } : {})).join('\n');
    expect(check(young)).toMatchObject({ result: 'PASS', reasons: [], flags: ['R5 gap: 3 films tagged more than 4 years below their rating age (Q1 Q2 Q3)'] });
    const two = ids.map((id, k) => line(id, k, k < 2 ? { age: 8 } : {})).join('\n');
    expect(check(two).flags).toEqual([]);
  });

  it('R5 never rejects: a G film at 13 and a PG film at 16 are flags', () => {
    const rated = { ...facts, Q4: { rating: 0, genres: [] }, Q5: { rating: 8, genres: [] } };
    const old = ids.map((id, k) => line(id, k, id === 'Q4' ? { age: 13 } : id === 'Q5' ? { age: 16 } : {})).join('\n');
    expect(check(old, { facts: rated })).toMatchObject({ result: 'PASS', reasons: [], flags: ['Q4: rated G, tagged age 13', 'Q5: rated PG, tagged age 16'] });
  });

  it('accepts moods out of order, puts them best first and flags the line', () => {
    const r = check(good.replace('Q2 2222 1 0 13 cozy:0.80', 'Q2 2222 1 0 13 cozy:0.70 funny:0.80'));
    expect(r).toMatchObject({ result: 'PASS', flags: ['Q2: moods put best first'] });
    expect(r.rows[1]!.m).toEqual([['funny', 0.8], ['cozy', 0.7]]);
    expect(r.rows[1]).not.toHaveProperty('reordered');
  });

  it('lists flags without rejecting', () => {
    const flagged = { ...facts, Q4: { rating: null, genres: ['horror'] }, Q5: { rating: null, genres: ['war'] } };
    const text = ids
      .map((id, k) =>
        id === 'Q4' ? line(id, k, { axes: '4421', fam: 1 }) : id === 'Q5' ? line(id, k, { fam: 1, age: 12 }) : id === 'Q6' ? line(id, k, { axes: '1141', fam: 1, age: 6 }) : line(id, k),
      )
      .join('\n');
    const r = check(text, { facts: flagged });
    expect(r.result).toBe('PASS');
    expect(r.flags).toEqual([
      'Q4: horror with intensity 2',
      'Q4: family 1 with horror',
      'Q5: family 1 with war',
      'Q5: family 1 with age 12',
      'Q6: family 1, age 6, intensity 4',
    ]);
  });
});
