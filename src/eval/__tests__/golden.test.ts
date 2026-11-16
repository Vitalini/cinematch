import { describe, expect, it } from 'vitest';
import { assertCoverage, goldenPrecision, indexLabels, judgedCoverage, parseLabels, parseQueries } from '../golden.ts';
import { mergeLabels } from '../label-cli.ts';
import { shuffled } from '../metrics.ts';

const query = (id: string, extra: object = {}) => JSON.stringify({ id, kind: 'mood', text: 'cozy', request: { moodId: 'cozy', company: 'solo' }, profile: 'none', ...extra });
const label = (q: string, f: string, l: 'fit' | 'miss' = 'fit') => ({ query_id: q, film_id: f, label: l, provisional: true });

describe('golden files', () => {
  it('parses valid queries and rejects a malformed line with its line number', () => {
    expect(parseQueries([query('q01'), query('q02')].join('\n'))).toHaveLength(2);
    expect(() => parseQueries(`${query('q01')}\n{"id":"q02",`)).toThrow(/queries\.jsonl:2: not valid JSON/);
    expect(() => parseQueries(query('q01', { request: { moodId: 'sleepy', company: 'solo' } }))).toThrow(/queries\.jsonl:1: request\.moodId/);
    expect(() => parseQueries([query('q01'), query('q01')].join('\n'))).toThrow(/duplicate query id q01/);
    expect(() => parseQueries(query('q01', { kind: 'seed' }))).toThrow(/without a seed/);
  });

  it('accepts the relevance set: other id letters and a profile with dislikes', () => {
    const profile = { love: ['Q1'], dislike: ['Q2'] };
    expect(parseQueries(query('r01', { profile }))[0]!.profile).toEqual(profile);
    expect(() => parseQueries(query('r01', { profile: { dislike: ['Q2'] } }))).toThrow(/profile/);
  });

  it('rejects a label for an unknown QID or an unknown query', () => {
    const queries = parseQueries(query('q01'));
    const labels = parseLabels(JSON.stringify(label('q01', 'Q1')));
    expect(indexLabels(labels, queries, new Set(['Q1'])).get('q01')?.get('Q1')).toBe('fit');
    expect(() => indexLabels(labels, queries, new Set(['Q2']))).toThrow(/unknown film Q1/);
    expect(() => indexLabels(parseLabels(JSON.stringify(label('q09', 'Q1'))), queries)).toThrow(/unknown query q09/);
    expect(() => parseLabels(JSON.stringify({ ...label('q01', 'tt123') }))).toThrow(/film_id/);
  });
});

describe('precision and coverage', () => {
  const queries = parseQueries([query('q01'), query('q02')].join('\n'));
  const labels = indexLabels([label('q01', 'Q1'), label('q01', 'Q2', 'miss'), label('q01', 'Q3'), label('q02', 'Q1')], queries);
  const ranking = new Map([
    ['q01', ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']],
    ['q02', ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']],
  ]);

  it('counts unlabelled films as misses', () => {
    expect(goldenPrecision(ranking, labels)).toBeCloseTo((2 / 5 + 1 / 5) / 2, 12);
    expect(judgedCoverage(ranking, labels)).toBeCloseTo(4 / 10, 12);
  });

  it('fails with "label more" below 0.9 coverage', () => {
    expect(() => assertCoverage('engine', ranking, labels)).toThrow(/^label more: engine top-5 coverage 0\.400/);
    const full = new Map([['q01', ['Q1', 'Q2', 'Q3']]]);
    expect(assertCoverage('engine', full, labels)).toBe(1);
  });
});

describe('labelling helpers', () => {
  it('merges labels, replacing a pair and marking every label provisional', () => {
    const merged = mergeLabels([label('q01', 'Q1'), label('q01', 'Q2')], [{ query_id: 'q01', film_id: 'Q2', label: 'miss' }, { query_id: 'q02', film_id: 'Q3', label: 'fit', title: 'T' }]);
    expect(merged).toEqual([label('q01', 'Q1'), label('q01', 'Q2', 'miss'), { query_id: 'q02', film_id: 'Q3', title: 'T', label: 'fit', provisional: true }]);
  });

  it('shuffles reproducibly', () => {
    const xs = Array.from({ length: 20 }, (_, i) => i);
    expect(shuffled(xs, 7)).toEqual(shuffled(xs, 7));
    expect(shuffled(xs, 7)).not.toEqual(xs);
    expect([...shuffled(xs, 7)].sort((a, b) => a - b)).toEqual(xs);
  });
});
