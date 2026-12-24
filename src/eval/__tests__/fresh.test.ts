import { describe, expect, it } from 'vitest';
import { byTitle, fixtureTaggedCandidates, fixtureTaggedSource, input } from '../../engine/__tests__/fixture-source.ts';
import { recommend } from '../../engine/recommend.ts';
import type { Candidate, CandidateSource } from '../../engine/types.ts';
import { checkUntagged, childLists, datedDifferences, freshFirst, freshMoods, untaggedPicks } from '../fresh.ts';
import { absentLabels, type PreparedQuery } from '../run.ts';

const TODAY = '2026-12-22';
const catalogOf = (films: readonly Candidate[], source: CandidateSource = fixtureTaggedSource(films)) => ({ source, byId: new Map(films.map((f) => [f.id, f])), catalogVersion: 'fixture-1' });
const released = (dates: Record<string, string>) => fixtureTaggedCandidates.map((c) => ({ ...c, releaseDate: dates[c.id] ?? c.releaseDate }));
const cozyTop = async () => (await recommend(input({ moodId: 'cozy', k: 5 }), { source: fixtureTaggedSource() })).items.map((i) => i.filmId);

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

  it('counts per mood by the request date', async () => {
    const [first, , third] = await cozyTop();
    const cozy = async (id: string) => (await freshMoods(catalogOf(released({ [id]: '2026-10-02' })), TODAY)).find((r) => r.moodId === 'cozy')!.first;
    expect(await cozy(first!)).toBe(1);
    expect(await cozy(third!)).toBe(0);
  });
});

describe('the request date', () => {
  const prepared = [input({ moodId: 'cozy', k: 5 }), input({ moodId: 'cozy', years: { from: 1990, to: 2010 }, k: 5 }), input({ moodId: 'tense', namesTopic: true, k: 5 })].map(
    (i, n) => ({ query: { id: `q${n}` }, input: i }) as PreparedQuery,
  );

  it('changes no pick, with fresh films among them', async () => {
    const fresh = Object.fromEntries((await cozyTop()).slice(2).map((id) => [id, '2026-10-02']));
    expect(await datedDifferences(catalogOf(released(fresh)), prepared, TODAY)).toEqual({ checked: 3, changed: [] });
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
    expect((await datedDifferences(catalogOf(fixtureTaggedCandidates, source), prepared, TODAY)).changed).toContain('q0');
  });
});

describe('untagged new films in lists for children', () => {
  it('covers With kids and each viewer under 18, and fails on one untagged fresh-lane film', async () => {
    const catalog = catalogOf(fixtureTaggedCandidates);
    const lists = await childLists(catalog, TODAY);
    expect(Object.keys(lists)).toHaveLength(12 * 4);
    expect(checkUntagged(lists, catalog.byId)).toMatch(/48 lists.*0 of the 0 in the catalogue, OK/);
    const waiting = new Map([...catalog.byId, ['Q1', { lane: 'fresh', tagged: false } as Candidate]]);
    expect(checkUntagged(lists, waiting)).toMatch(/0 of the 1 in the catalogue, OK/);

    const id = lists['kids cozy']![0]!;
    const only = (over: Partial<Candidate>) => new Map([[id, { ...catalog.byId.get(id)!, ...over }]]);
    const one = { 'kids cozy': [id] };
    expect(untaggedPicks(one, only({ lane: 'fresh', tagged: false }))).toEqual([`kids cozy ${id}`]);
    expect(() => checkUntagged(one, only({ lane: 'fresh', tagged: false }))).toThrow(/kids cozy/);
    expect(untaggedPicks(one, only({ lane: 'fresh', tagged: true }))).toEqual([]);
    expect(untaggedPicks(one, only({ lane: null, tagged: false }))).toEqual([]);
  });
});

describe('labels of films another catalogue holds', () => {
  it('names each absent film once and is silent without one', () => {
    const labels = ['Q1', 'Q2', 'Q2'].map((film_id) => ({ film_id }));
    expect(absentLabels('mood', labels, new Map([['Q1', {}]]))).toMatch(/^mood: 2 labels.*\(Q2\)/);
    expect(absentLabels('mood', labels, new Map([['Q1', {}], ['Q2', {}]]))).toBeNull();
  });

  it('stops on a catalogue without films, where every score would be zero', () => {
    expect(() => absentLabels('main', [{ film_id: 'Q1' }], new Map())).toThrow('the catalogue holds no films');
  });
});
