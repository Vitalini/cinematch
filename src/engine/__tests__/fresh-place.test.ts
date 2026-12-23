import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { eraOf, ERA_IDS } from '../about.ts';
import { buildFilters, passesFilters } from '../filters.ts';
import { isFresh } from '../fresh.ts';
import { breaksCap, inEras, keepFreshPlace, requestCaps, type Caps } from '../mmr.ts';
import { MOODS } from '../moods.ts';
import { rank, recommend } from '../recommend.ts';
import type { Scored } from '../score.ts';
import type { Candidate, CandidateSource, EraId, RecommendInput, RecommendResult, StatedTaste } from '../types.ts';
import { DEFAULT_WEIGHTS } from '../weights.ts';
import { byTitle, fixtureTaggedCandidates, fixtureTaggedSource, fixtureVector, input } from './fixture-source.ts';

/** On this day "Perfect Days" is the one fresh fixture film. */
const TODAY = '2024-06-01';
const PERFECT_DAYS = byTitle('Perfect Days');
const source = fixtureTaggedSource();
const idsOf = (r: RecommendResult) => r.items.map((i) => i.filmId);
const dated = (i: RecommendInput): RecommendInput => ({ ...i, today: TODAY });
const both = async (i: RecommendInput, from: CandidateSource = source) => [await recommend(i, { source: from }), await recommend(dated(i), { source: from })] as const;
const stated = (eras: EraId[]): StatedTaste => ({ watchWith: [], lovedGenres: [], neverGenres: [], eras, intensity: null });
const released = (r: RecommendResult) => r.items.filter((i) => i.reasons.some((f) => f.kind === 'release')).map((i) => i.filmId);

const blank = fixtureTaggedCandidates[0]!;
let serial = 0;
/** A scored film with no series, genre or year of its own, so it breaks no cap unless a test says so. */
const film = (id: string, mood: number, over: Partial<Candidate> = {}, quality = 0.5): Scored => ({
  candidate: { ...blank, id, seriesQid: null, franchiseQid: null, primaryGenre: `genre-${serial++}`, year: null, ...over },
  components: { taste: 0, mood, quality, popularity: 0, novelty: 0 },
  baseScore: 0.5,
  fitScore: 0.5,
  score: 0.5,
});
const caps: Caps = DEFAULT_WEIGHTS;
const names = (r: { picked: readonly Scored[] }) => r.picked.map((s) => s.candidate.id).join('');
const five = () => [film('a', 0.9), film('b', 0.8), film('c', 0.7), film('d', 0.6), film('e', 0.5)];

describe('the kept place: where a film goes', () => {
  it('leads when it fits at least as well as the first pick, else it is second; the last pick leaves', () => {
    for (const [mood, order] of [[0.95, 'Fabcd'], [0.9, 'Fabcd'], [0.89, 'aFbcd']] as const) {
      const film0 = film('F', mood);
      const r = keepFreshPlace(five(), [film0], 'mood', caps, []);
      expect(names(r)).toBe(order);
      expect(r.broughtIn).toBe(film0);
    }
  });

  it('compares quality for a request with constraints only', () => {
    expect(names(keepFreshPlace(five(), [film('F', 1, {}, 0.4)], 'quality', caps, []))).toBe('aFbcd');
    expect(names(keepFreshPlace(five(), [film('F', 0, {}, 0.6)], 'quality', caps, []))).toBe('Fabcd');
  });

  it('moves a qualifying pick up and brings no other film in', () => {
    const picks = five();
    const r = keepFreshPlace(picks, [film('F', 1), picks[3]!], 'mood', caps, []);
    expect(names(r)).toBe('adbce');
    expect(r.broughtIn).toBeNull();
  });

  it('keeps an empty list empty, and a list of one film when the fresh film would be second', () => {
    expect(names(keepFreshPlace([], [film('F', 1)], 'mood', caps, []))).toBe('');
    expect(names(keepFreshPlace([film('a', 0.9)], [film('F', 0.8)], 'mood', caps, []))).toBe('a');
    expect(names(keepFreshPlace([film('a', 0.9)], [film('F', 0.9)], 'mood', caps, []))).toBe('F');
  });
});

describe('the kept place: what a swap may not break', () => {
  /** Two picks from the newest era, at the places given. */
  const withNew = (...at: number[]) => five().map((s, i) => (at.includes(i) ? { ...s, candidate: { ...s.candidate, year: 2015 } } : s));
  const recent = { year: 2025 };

  it('takes out the lowest pick whose removal keeps the era cap', () => {
    expect(names(keepFreshPlace(withNew(1, 3), [film('F', 0.8, recent)], 'mood', caps, []))).toBe('aFbce');
  });

  /** The picks with a series (a third film of it is one too many) at `at`. */
  const series = (at: number[]) => five().map((s, i) => (at.includes(i) ? { ...s, candidate: { ...s.candidate, seriesQid: 'QS' } } : s));
  const fresh = film('F', 0.8, { seriesQid: 'QS' });
  const holds = (...ids: string[]) => [{ counts: (s: Scored) => ids.includes(s.candidate.id), min: ids.length }];

  it('takes out the lowest film of a full series, and leaves the list alone when a quota holds both', () => {
    expect(names(keepFreshPlace(series([1, 2]), [fresh], 'mood', caps, []))).toBe('aFbde');
    const r = keepFreshPlace(series([1, 2]), [fresh], 'mood', caps, holds('b', 'c'));
    expect(names(r)).toBe('abcde');
    expect(r.broughtIn).toBeNull();
  });

  it('gives the place to the second film when the best one has no legal swap', () => {
    const second = film('G', 0.8);
    const r = keepFreshPlace(series([1, 2]), [fresh, second], 'mood', caps, holds('b', 'c'));
    expect(names(r)).toBe('aGbcd');
    expect(r.broughtIn).toBe(second);
  });

  it('keeps the only taste pick and three films of the stated eras', () => {
    expect(names(keepFreshPlace(five(), [film('F', 0.8)], 'mood', caps, [{ counts: (s) => s.candidate.id === 'e', min: 1 }]))).toBe('aFbce');
    const picks = five().map((s, i) => (i >= 2 ? { ...s, candidate: { ...s.candidate, year: 1965 } } : s));
    const era = eraOf(1965)!;
    expect(names(keepFreshPlace(picks, [film('F', 0.8, recent)], 'mood', caps, [{ counts: inEras([era]), min: 3 }]))).toBe('aFcde');
  });
});

describe('one fresh film in the first two cards', () => {
  it.each(['calm_beautiful', 'romantic', 'moving'] as const)('AE1: %s shows it, and the other four are four of the five without the rule', async (moodId) => {
    const [before, after] = await both(input({ moodId }));
    expect(idsOf(before)).not.toContain(PERFECT_DAYS);
    expect(idsOf(after).slice(0, 2)).toContain(PERFECT_DAYS);
    const rest = after.items.filter((i) => i.filmId !== PERFECT_DAYS);
    expect(rest).toHaveLength(4);
    // Every other pick keeps its score, components and reasons.
    for (const item of rest) expect(before.items).toContainEqual(item);
    expect(released(after)).toEqual([PERFECT_DAYS]);
    expect(after.items.find((i) => i.filmId === PERFECT_DAYS)!.reasons[0]).toEqual({ kind: 'release', date: '2023-05-25' });
  });

  it('AE2: a mood the fresh film fits less well than the median of the well-fitting films gives the same answer', async () => {
    const [before, after] = await both(input({ moodId: 'cozy' }));
    expect(after.items).toEqual(before.items);
  });

  it('AE2: a mood no fresh film fits well gives the same answer', async () => {
    const [before, after] = await both(input({ moodId: 'scary' }));
    expect(after.items).toEqual(before.items);
  });

  it('AE3: stated eras without the newest one give the same answer; with it the film may enter', async () => {
    const [before, after] = await both(input({ moodId: 'calm_beautiful' }, { stated: stated(['1970s_80s']) }));
    expect(after.items).toEqual(before.items);
    const [, open] = await both(input({ moodId: 'calm_beautiful' }, { stated: stated(['1970s_80s', '2010s_now']) }));
    expect(idsOf(open).slice(0, 2)).toContain(PERFECT_DAYS);
  });

  it('gives the same answer to a request that names years, a release, a film, a person or a topic', async () => {
    const base = { moodId: 'calm_beautiful' } as const;
    for (const request of [
      { years: { from: 2010, to: 2024 } },
      { released: { from: '2022-06-01', to: TODAY } },
      { seed: { filmId: byTitle('Arrival'), modifiers: [] } },
      { onlyIds: [PERFECT_DAYS, byTitle('Arrival'), byTitle('Coco')] },
      { namesTopic: true, queryVector: fixtureVector(byTitle('Coco')) },
    ]) {
      const [before, after] = await both(input({ ...base, ...request }));
      expect(after.items, JSON.stringify(Object.keys(request))).toEqual(before.items);
    }
  });

  it('AE12: a fresh film the score picked lower moves up with no release reason', () => {
    // The day makes two older picks fresh: the list keeps its films, and none is brought in.
    const i = input({ moodId: 'calm_beautiful' });
    const refs = { seed: null, liked: [] };
    const before = rank(fixtureTaggedCandidates, i, DEFAULT_WEIGHTS, refs);
    const low = before.items[3]!.filmId;
    const films = fixtureTaggedCandidates.map((c) => (c.id === low ? { ...c, releaseDate: '2024-03-08' } : c.id === PERFECT_DAYS ? { ...c, releaseDate: null } : c));
    const after = rank(films, dated(i), DEFAULT_WEIGHTS, refs);
    expect(idsOf(after).slice(0, 2)).toContain(low);
    expect(idsOf(after).sort()).toEqual(idsOf(before).sort());
    expect(released(after)).toEqual([]);
  });

  it('takes a film only the fresh read has, and that read changes no score of the others', async () => {
    const others = fixtureTaggedCandidates.filter((c) => c.id !== PERFECT_DAYS);
    const split: CandidateSource = { ...source, candidates: fixtureTaggedSource(others).candidates };
    const [before, after] = await both(input({ moodId: 'calm_beautiful' }), split);
    expect(idsOf(after).slice(0, 2)).toContain(PERFECT_DAYS);
    for (const item of after.items) if (item.filmId !== PERFECT_DAYS) expect(before.items).toContainEqual(item);
  });

  it('never takes a film the viewer marked "not this", or one already shown', async () => {
    for (const profile of [{ notThisIds: new Set([PERFECT_DAYS]) }, { excludeIds: new Set([PERFECT_DAYS]) }]) {
      const [before, after] = await both(input({ moodId: 'calm_beautiful' }, profile));
      expect(after.items).toEqual(before.items);
    }
  });

  it('AE4: with kids only a film tagged for the family takes the place', async () => {
    const i = input({ moodId: 'cozy', company: 'kids' });
    const model = fixtureTaggedCandidates.find((c) => c.id === byTitle('My Neighbor Totoro'))!;
    const withTags = (tags: { family: boolean | null; ageMin: number | null }) => {
      const film: Candidate = { ...model, id: PERFECT_DAYS, seriesQid: null, franchiseQid: null, year: 2023, releaseDate: '2023-05-25', lane: 'fresh', tagged: tags.family != null, mood: { ...model.mood!, ...tags } };
      return fixtureTaggedSource(fixtureTaggedCandidates.map((c) => (c.id === PERFECT_DAYS ? film : c)));
    };
    const untagged = await recommend(dated(i), { source: withTags({ family: null, ageMin: null }) });
    expect(idsOf(untagged)).not.toContain(PERFECT_DAYS);
    const tagged = await recommend(dated(i), { source: withTags({ family: true, ageMin: 6 }) });
    expect(idsOf(tagged).slice(0, 2)).toContain(PERFECT_DAYS);
  });
});

describe('any request', () => {
  const byId = new Map(fixtureTaggedCandidates.map((c) => [c.id, c]));
  const ids = [...byId.keys()];
  const idSet = fc.subarray(ids, { maxLength: 12 }).map((a) => new Set(a));
  const arb = fc.record({
    moodId: fc.option(fc.constantFrom(...MOODS.map((m) => m.id)), { nil: undefined }),
    company: fc.constantFrom('solo' as const, 'kids' as const),
    maxRuntimeMin: fc.option(fc.integer({ min: 80, max: 200 }), { nil: undefined }),
    k: fc.integer({ min: 1, max: 10 }),
    likedIds: idSet,
    notThisIds: idSet,
    excludeIds: idSet,
    eras: fc.subarray([...ERA_IDS]),
    // The year decides how many films are fresh; the fixture ends in 2023.
    today: fc.constantFrom('2024-06-01', '2020-01-15', '2016-03-01', '1996-07-01'),
  });

  it('keeps the filters, the length and the caps, repeats no film, and brings in at most one fresh film', async () => {
    await fc.assert(
      fc.asyncProperty(arb, async ({ moodId, company, maxRuntimeMin, k, eras, today, ...sets }) => {
        const i = input({ moodId, company, maxRuntimeMin, k }, { ...sets, stated: stated(eras) });
        const before = await recommend(i, { source });
        const after = await recommend({ ...i, today }, { source });
        const got = idsOf(after);
        expect(got).toHaveLength(before.items.length);
        expect(new Set(got).size).toBe(got.length);
        const filters = buildFilters(i);
        const old = new Set(idsOf(before));
        const entered = got.filter((id) => !old.has(id));
        expect(entered.length).toBeLessThanOrEqual(1);
        expect(released(after)).toEqual(entered);
        for (const id of entered) {
          const film = byId.get(id)!;
          expect(passesFilters(film, filters)).toBe(true);
          expect(isFresh(film.releaseDate, today)).toBe(true);
          expect(got.indexOf(id)).toBeLessThan(2);
          const others = got.slice(0, 5).filter((g) => g !== id).map((g) => ({ candidate: byId.get(g)! }) as Scored);
          expect(breaksCap({ candidate: film } as Scored, others, requestCaps(i, DEFAULT_WEIGHTS))).toBe(false);
        }
      }),
      { numRuns: 300 },
    );
  });
});
