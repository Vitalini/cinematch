import { describe, expect, it } from 'vitest';
import { eraOf } from '../about.ts';
import { compareQids } from '../filters.ts';
import { MOODS } from '../moods.ts';
import { rank } from '../recommend.ts';
import type { Candidate, EraId, RecommendProfile, RecommendRequest, StatedTaste } from '../types.ts';
import { fixtureTaggedCandidates, input } from './fixture-source.ts';

/** The rows e1 to e7 of the registered scenarios: the lead and the picks in the stated eras. */

const NO_ANSWERS: StatedTaste = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
const RECENT: EraId = '2010s_now';
const base = fixtureTaggedCandidates.find((c) => c.mood != null && !c.documentary)!;
let last = 0;
/** A film unlike any other to every cap. Without a mood in the request its score is half its `qualityPct`, plus a constant and the stated-era term. */
const film = (qualityPct: number, year: number, over: Partial<Candidate> = {}, intensity = 0.75): Candidate => {
  const id = `Q${++last}`;
  return { ...base, id, year, qualityPct, popPct: 0.5, primaryGenre: id, seriesQid: null, franchiseQid: null, mood: { ...base.mood!, axes: { ...base.mood!.axes, intensity } }, ...over };
};
const recent = (n: number, qualityPct = 0.2, over: Partial<Candidate> = {}) => Array.from({ length: n }, (_, i) => film(qualityPct - i / 1000, 2012 + (i % 10), over));
const older = (n: number, qualityPct = 0.8) => Array.from({ length: n }, (_, i) => film(qualityPct - i / 1000, 1950 + ((i * 10) % 50)));
const isRecent = (c: Candidate) => eraOf(c.year) === RECENT;

const picks = (films: readonly Candidate[], stated: Partial<StatedTaste>, request: Partial<RecommendRequest> = {}, profile: Partial<RecommendProfile> = {}) =>
  rank(films, input(request, { stated: { ...NO_ANSWERS, ...stated }, ...profile })).items.map((i) => films.find((c) => c.id === i.filmId)!);

describe('the stated eras', () => {
  it('e3: the best film in the eras leads a better one outside', () => {
    const inside = recent(5);
    const list = picks([...older(6), ...inside], { eras: [RECENT] });
    expect(list[0]).toBe(inside[0]);
    expect(list.filter(isRecent)).toHaveLength(4);
    expect(picks([...older(6), ...inside], { eras: [RECENT], intensity: 'some_tension' })[0]).toBe(inside[0]);
  });

  it('e4: without a calm film and a film in the eras the list is the one of a viewer without answers', () => {
    const films = older(12);
    for (const intensity of [null, 'some_tension'] as const) expect(picks(films, { eras: [RECENT], intensity }), String(intensity)).toEqual(picks(films, {}));
  });

  it('e1: a calm film in the eras leads, and four of the five are in the eras', () => {
    const calm = film(0.1, 2014, {}, 0.5);
    const list = picks([...older(6), ...recent(5), film(0.9, 1960, {}, 0.25), calm], { eras: [RECENT], intensity: 'some_tension' });
    expect(list[0]).toBe(calm);
    expect(list.filter(isRecent).length).toBeGreaterThanOrEqual(4);
  });

  it('e2: with calm films only outside the eras the best of them leads four films in the eras', () => {
    const calm = [film(0.3, 1960, {}, 0.5), film(0.2, 1980, {}, 0)];
    const list = picks([...older(6), ...recent(4), ...calm], { eras: [RECENT], intensity: 'some_tension' });
    expect(list[0]).toBe(calm[0]);
    expect(list.slice(1).every(isRecent)).toBe(true);
  });

  it('e5: eras alone read no intensity, and "some tension" alone reads no era', () => {
    const [calm, inside] = [film(0.1, 1995, {}, 0.25), film(0.2, 2015)];
    const films = [...older(8), calm, inside];
    expect(picks(films, { eras: [RECENT] })[0]).toBe(inside);
    const list = picks(films, { intensity: 'some_tension' });
    expect(list[0]).toBe(calm);
    // The others are the best of today beside that lead.
    expect(list.slice(1)).toEqual(films.slice(0, 4));
    const tense = films.filter((c) => c !== calm);
    expect(picks(tense, { intensity: 'some_tension' })).toEqual(picks(tense, {}));
    for (const intensity of ['gentle', 'anything'] as const) expect(picks(films, { intensity }), intensity).toEqual(picks(films.filter((c) => intensity === 'anything' || c === calm), {}));
  });

  it('takes a film without a known intensity for no calm one', () => {
    const unknown = film(0.9, 1960, { mood: null });
    const calm = film(0.1, 1970, {}, 0.5);
    expect(picks([unknown, ...older(6), calm], { intensity: 'some_tension' })[0]).toBe(calm);
  });

  it('e6: uses every film in the eras that keeps the caps beside the lead, and still shows five', () => {
    for (const n of [0, 1, 2, 3]) {
      const list = picks([...older(8), ...recent(1 + n)], { eras: [RECENT] });
      expect([list.length, list.filter(isRecent).length], String(n)).toEqual([5, 1 + n]);
    }
    // Four of one genre: two of them keep the caps.
    const oneGenre = picks([...older(8), ...recent(4, 0.2, { primaryGenre: 'crime' })], { eras: [RECENT] });
    expect([oneGenre.length, oneGenre.filter(isRecent).length]).toEqual([5, 2]);
  });

  it('goes back a step when the best films would leave too few places under the caps', () => {
    // The lead and the next best film fill the genre and the series that the two last films need.
    const lead = film(0.9, 2012, { primaryGenre: 'crime' });
    const blocks = film(0.8, 2013, { primaryGenre: 'crime', seriesQid: 'Q500' });
    const needed = [film(0.3, 2014, { primaryGenre: 'crime' }), film(0.29, 2015, { primaryGenre: 'war', seriesQid: 'Q500' }), film(0.28, 2016, { primaryGenre: 'war', seriesQid: 'Q500' })];
    const list = picks([...older(6), lead, blocks, ...needed], { eras: [RECENT] });
    expect(list[0]).toBe(lead);
    expect(list.filter(isRecent).map((c) => c.id).sort()).toEqual([lead, ...needed].map((c) => c.id).sort());
  });

  it('reads the 90 best films only: a film in the eras behind them neither leads nor counts', () => {
    const films = older(90, 0.9);
    expect(picks([...films, film(0, 2015)], { eras: [RECENT] }).filter(isRecent)).toEqual([]);
  });

  it('holds for a mood, for the next five and with less widely known films only', () => {
    for (const m of MOODS) {
      const films = [...older(20), ...recent(14, 0.9), ...recent(6, 0.95, { popPct: 0.9 })];
      const request = { moodId: m.id, lesserKnown: true };
      const first = picks(films, { eras: [RECENT] }, request);
      const second = picks(films, { eras: [RECENT] }, { ...request, excludeIds: first.map((c) => c.id) });
      for (const page of [first, second]) {
        expect(page.filter(isRecent).length, m.id).toBeGreaterThanOrEqual(4);
        expect(isRecent(page[0]!), m.id).toBe(true);
        expect(page.every((c) => c.popPct! <= 0.75), m.id).toBe(true);
      }
      expect(new Set([...first, ...second]).size).toBe(10);
    }
  });

  it('keeps the first five of a list of ten to the eras', () => {
    expect(picks([...older(20), ...recent(4)], { eras: [RECENT] }, { k: 10 }).slice(0, 5).filter(isRecent)).toHaveLength(4);
  });

  it('says of each film that the eras brought in that they did', () => {
    const inside = recent(4);
    const { items } = rank([...older(8), ...inside], input({}, { stated: { ...NO_ANSWERS, eras: [RECENT] } }));
    const said = items.filter((i) => i.reasons.some((r) => r.kind === 'liked_era')).map((i) => i.filmId);
    expect(said.sort()).toEqual(inside.map((c) => c.id).sort());
  });

  it('acts on no request with a topic', () => {
    const films = [...older(8), ...recent(5)];
    expect(picks(films, { eras: [RECENT] }, { namesTopic: true })).toEqual(picks(films, {}, { namesTopic: true }));
  });

  it('lets a taste pick replace neither the lead nor one of the four', () => {
    // The loved films and the one film close to them have an embedding of their own.
    const away = new Float32Array(base.embedding.length);
    away[0] = 1;
    const loved = [1, 2, 3].map((i) => film(0.5, 1980, { embedding: away, id: `Q9000${i}` }));
    const close = film(0.1, 1960, { embedding: away });
    const liked = { likedIds: new Set(loved.map((c) => c.id)), ratedCount: 3 };
    const ask = (films: Candidate[]) => rank(films, input({ k: 4 }, { stated: { ...NO_ANSWERS, eras: [RECENT] }, ...liked }), undefined, { liked: loved }).items.map((i) => i.filmId);
    const inside = recent(4);
    expect(ask([...older(6), ...inside, close])).toEqual(inside.map((c) => c.id));
    // With one place outside the eras the taste pick still takes it.
    expect(ask([...older(6), ...inside.slice(0, 3), close]).at(-1)).toBe(close.id);
  });
});

describe('e7: 200 invented sets with caps, against a full search', () => {
  /** A small generator with a fixed seed. */
  const random = (seed: number) => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const BANDS: Array<[EraId, number]> = [['classics', 1950], ['1970s_80s', 1975], ['1990s_2000s', 1995], ['2010s_now', 2015]];
  const bandOf = (c: Candidate) => BANDS.find(([, year]) => year === c.year)![0];
  const most = (list: readonly Candidate[], key: (c: Candidate) => string | null) => {
    const counts: Record<string, number> = {};
    for (const c of list) if (key(c)) counts[key(c)!] = (counts[key(c)!] ?? 0) + 1;
    return Math.max(0, ...Object.values(counts));
  };
  const keepsCaps = (list: readonly Candidate[], eras: readonly EraId[]) => most(list, (c) => c.primaryGenre) <= 2 && most(list, (c) => c.seriesQid) <= 2 && (eras.length < 3 && eras.length > 0 ? true : most(list, bandOf) <= 2);
  /** The most of `rest`, `want` at most, that keep the caps with `list`: every subset is tried. */
  const largest = (list: readonly Candidate[], rest: readonly Candidate[], want: number, eras: readonly EraId[]): number =>
    want === 0 ? 0 : Math.max(0, ...rest.map((c, i) => (keepsCaps([...list, c], eras) ? 1 + largest([...list, c], rest.slice(i + 1), want - 1, eras) : 0)));

  it('gives the same lead and the same number in the eras', () => {
    const next = random(20261225);
    const choose = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
    let compared = 0;
    let tight = 0;
    for (let n = 0; n < 200; n++) {
      const eras = BANDS.map(([id]) => id).filter(() => next() < 0.45);
      const tension = next() < 0.5;
      const quietest = choose([0, 0.75]);
      const films = Array.from({ length: 8 + Math.floor(next() * 10) }, () =>
        film(Math.round(next() * 1000) / 1000, choose(BANDS)[1], { primaryGenre: choose(['crime', 'war', 'comedy', 'horror']), seriesQid: next() < 0.4 ? choose(['Q1', 'Q2']) : null }, Math.max(quietest, choose([0, 0.25, 0.5, 0.75]))),
      );
      const inside = (c: Candidate) => eras.includes(bandOf(c));
      const score = (c: Candidate) => c.qualityPct! / 2 + (inside(c) ? 0.1 : 0);
      const best = (of: (c: Candidate) => boolean) => films.filter(of).sort((a, b) => score(b) - score(a) || compareQids(a.id, b.id))[0];
      const calm = (c: Candidate) => tension && c.mood!.axes.intensity <= 0.5;
      const lead = best((c) => calm(c) && inside(c)) ?? best(calm) ?? best(inside);
      const list = picks(films, { eras, intensity: tension ? 'some_tension' : null });
      expect(list, String(n)).toHaveLength(5);
      if (!lead) continue;
      expect(list[0]!.id, String(n)).toBe(lead.id);
      if (!eras.length) continue;
      const own = inside(lead) ? 1 : 0;
      const expected = own + largest([lead], films.filter((c) => c !== lead && inside(c)), 4 - own, eras);
      const got = Math.min(4, list.filter(inside).length);
      // A list that the caps left short is filled past them, and then it may hold more.
      if (keepsCaps(list, eras)) expect(got, String(n)).toBe(expected);
      else expect(got, String(n)).toBeGreaterThanOrEqual(expected);
      compared++;
      if (expected < 4) tight++;
    }
    expect(compared).toBeGreaterThan(100);
    expect(tight).toBeGreaterThan(20);
  });
});
