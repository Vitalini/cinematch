import { describe, expect, it } from 'vitest';
import { byTitle, fixtureTaggedCandidates, fixtureTaggedSource, input } from '../../engine/__tests__/fixture-source.ts';
import { recommend } from '../../engine/recommend.ts';
import type { Candidate, CandidateSource } from '../../engine/types.ts';
import { checkUntagged, childLists, datedDifferences, formatFreshCounts, freshCounts, freshFirst, freshMoods, untaggedPicks } from '../fresh.ts';
import type { PreparedQuery } from '../run.ts';

const TODAY = '2026-12-22';
const catalogOf = (films: readonly Candidate[], source: CandidateSource = fixtureTaggedSource(films)) => ({ source, byId: new Map(films.map((f) => [f.id, f])), catalogVersion: 'fixture-1' });
const released = (dates: Record<string, string>) => fixtureTaggedCandidates.map((c) => ({ ...c, releaseDate: dates[c.id] ?? c.releaseDate }));
const cozyTop = async () => (await recommend(input({ moodId: 'cozy', k: 5 }), { source: fixtureTaggedSource() })).items.map((i) => i.filmId);

describe('the fresh counts', () => {
  it('counts the qualifying films per mood at both sizes and prints no title', async () => {
    const [first] = await cozyTop();
    const rows = await freshCounts(catalogOf(released({ [first!]: '2026-10-02' })), TODAY);
    expect(rows).toHaveLength(12);
    expect(rows.find((r) => r.moodId === 'cozy')!.counts).toEqual([1, 1]);
    for (const r of rows) expect(r.counts[1]).toBeGreaterThanOrEqual(r.counts[0]!);
    const text = formatFreshCounts(rows);
    expect(text).toMatch(/size 30 +size 90/);
    expect(text).toMatch(/moods with one +\d+\/12 +\d+\/12/);
    expect(text).not.toContain(first!);
    for (const { counts } of await freshCounts(catalogOf(fixtureTaggedCandidates), TODAY)) expect(counts).toEqual([0, 0]);
  });
});

describe('the fresh report', () => {
  it('counts cards one and two only', () => {
    const byId = catalogOf(released({ Q1: TODAY })).byId;
    const [a, b, c] = ['Arrival', 'Coco', 'Dune'].map(byTitle) as [string, string, string];
    const fresh = catalogOf(released({ [a]: '2026-10-02', [c]: '2026-10-02' })).byId;
    expect(freshFirst([a, b, c], fresh, TODAY)).toBe(1);
    expect(freshFirst([b, a, c], fresh, TODAY)).toBe(1);
    expect(freshFirst([b, 'Q1', a], fresh, TODAY)).toBe(0);
    expect(freshFirst([a, c], fresh, TODAY)).toBe(2);
    expect(freshFirst([a, b], byId, TODAY)).toBe(0);
  });

  it('knows that a fresh film below the second card had a place, and that a mood without one had none', async () => {
    const third = (await cozyTop())[2]!;
    const rows = await freshMoods(catalogOf(released({ [third]: '2026-10-02' })), TODAY);
    expect(rows.find((r) => r.moodId === 'cozy')).toMatchObject({ possible: true });
    expect((await freshMoods(catalogOf(fixtureTaggedCandidates), TODAY)).every((r) => !r.possible && r.first === 0)).toBe(true);
  });
});

describe('requests outside the rule', () => {
  const prepared = [input({ moodId: 'cozy', k: 5 }), input({ moodId: 'cozy', years: { from: 1990, to: 2010 }, k: 5 }), input({ moodId: 'tense', namesTopic: true, k: 5 })].map(
    (i, n) => ({ query: { id: `q${n}` }, input: i }) as PreparedQuery,
  );

  it('leaves the requests of the rule out and finds no change by the date', async () => {
    expect(await datedDifferences(catalogOf(fixtureTaggedCandidates), prepared, TODAY)).toEqual({ checked: 2, changed: [] });
  });

  it('names a query whose picks change between the two runs', async () => {
    let films = fixtureTaggedCandidates;
    const source: CandidateSource = {
      ...fixtureTaggedSource(),
      async candidates(q) {
        const found = await fixtureTaggedSource(films).candidates(q);
        films = films.filter((f) => f.id !== found[0]!.id && f.id !== found.at(-1)!.id).slice(20);
        return found;
      },
    };
    expect((await datedDifferences(catalogOf(fixtureTaggedCandidates, source), prepared, TODAY)).changed).toContain('q1');
  });
});

describe('untagged new films in lists for children', () => {
  it('covers With kids and each viewer under 18, and fails on one untagged fresh-lane film', async () => {
    const catalog = catalogOf(fixtureTaggedCandidates);
    const lists = await childLists(catalog, TODAY);
    expect(Object.keys(lists)).toHaveLength(12 * 4);
    expect(checkUntagged(lists, catalog.byId)).toMatch(/48 lists.*OK/);

    const id = lists['kids cozy']![0]!;
    const only = (over: Partial<Candidate>) => new Map([[id, { ...catalog.byId.get(id)!, ...over }]]);
    const one = { 'kids cozy': [id] };
    expect(untaggedPicks(one, only({ lane: 'fresh', tagged: false }))).toEqual([`kids cozy ${id}`]);
    expect(() => checkUntagged(one, only({ lane: 'fresh', tagged: false }))).toThrow(/kids cozy/);
    expect(untaggedPicks(one, only({ lane: 'fresh', tagged: true }))).toEqual([]);
    expect(untaggedPicks(one, only({ lane: null, tagged: false }))).toEqual([]);
  });
});
