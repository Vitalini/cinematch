import { describe, expect, it } from 'vitest';
import { ERA_IDS, eraOf } from '../about.ts';
import { keepStatedEras, requestCaps, selectDiverse } from '../mmr.ts';
import { MOODS } from '../moods.ts';
import { firstWellFitting, recommend } from '../recommend.ts';
import type { Scored } from '../score.ts';
import type { EraId, StatedTaste } from '../types.ts';
import { DEFAULT_WEIGHTS } from '../weights.ts';
import { fixtureCandidates, fixtureSource, fixtureTaggedCandidates, fixtureTaggedSource, input } from './fixture-source.ts';

const NO_ANSWERS: StatedTaste = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
const answers = (eras: EraId[]) => ({ stated: { ...NO_ANSWERS, eras } });
const inEras = (eras: readonly EraId[]) => (year: number | null) => eras.includes(eraOf(year)!);

describe('the stated-era quota', () => {
  for (const [name, films, source] of [
    ['zero-shot', fixtureCandidates, fixtureSource],
    ['tagged', fixtureTaggedCandidates, fixtureTaggedSource],
  ] as const) {
    it(`gives a "2010 on" profile 3 of 5 from 2010 on in every bare mood whose well-fitting set has 3 (${name} fixture)`, async () => {
      const recent = inEras(['2010s_now']);
      let checked = 0;
      for (const m of MOODS) {
        const req = input({ moodId: m.id }, answers(['2010s_now']));
        const available = firstWellFitting(films, req).filter((s) => recent(s.candidate.year)).length;
        const { items } = await recommend(req, { source: source() });
        const byId = new Map(films.map((c) => [c.id, c]));
        const inside = items.filter((i) => recent(byId.get(i.filmId)!.year)).length;
        if (available >= 3) {
          expect(inside, m.id).toBeGreaterThanOrEqual(3);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
    });
  }

  it('leaves a request with no stated era, an explicit request and a stated era already met as they were', async () => {
    const source = fixtureSource();
    const plain = await recommend(input({ moodId: 'tense' }), { source });
    const noEra = await recommend(input({ moodId: 'tense' }, answers([])), { source });
    expect(noEra.items.map((i) => i.filmId)).toEqual(plain.items.map((i) => i.filmId));
    const typed = input({ moodId: 'tense', namesTopic: true }, answers(['2010s_now']));
    const typedPlain = input({ moodId: 'tense', namesTopic: true });
    expect((await recommend(typed, { source })).items.map((i) => i.filmId)).toEqual((await recommend(typedPlain, { source })).items.map((i) => i.filmId));
  });

  it('swaps the lowest picks outside the eras for the best in-era films that keep the caps, and stops when none is left', () => {
    const at = (id: string, year: number, score: number, primaryGenre = id) => ({ candidate: { ...fixtureCandidates[0]!, id, year, primaryGenre, seriesQid: null, franchiseQid: null }, score }) as Scored;
    const picked = [at('Q1', 1990, 0.9), at('Q2', 1980, 0.8), at('Q3', 2015, 0.7), at('Q4', 1975, 0.6), at('Q5', 1960, 0.5)];
    const pool = [...picked, at('Q6', 2012, 0.4, 'Q3'), at('Q7', 2020, 0.3, 'Q3'), at('Q8', 2011, 0.2)];
    const out = keepStatedEras(picked, pool, ['2010s_now'], requestCaps(input({ moodId: 'tense' }, answers(['2010s_now'])), DEFAULT_WEIGHTS));
    // Q5 gives way to Q6; Q7 would be a third film of genre Q3, so Q4 gives way to Q8.
    expect(out.map((s) => s.candidate.id)).toEqual(['Q1', 'Q2', 'Q3', 'Q8', 'Q6']);
    expect(keepStatedEras(picked, picked, ['2010s_now'], DEFAULT_WEIGHTS).map((s) => s.candidate.id)).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);
  });
});

describe('the era spread', () => {
  const bandCounts = (years: ReadonlyArray<number | null>) => {
    const n = new Map<EraId, number>();
    for (const y of years) if (eraOf(y)) n.set(eraOf(y)!, (n.get(eraOf(y)!) ?? 0) + 1);
    return Math.max(0, ...n.values());
  };

  it('never takes a third film of one band', () => {
    const at = (id: string, year: number, score: number) => ({ candidate: { ...fixtureCandidates[0]!, id, year, primaryGenre: id, seriesQid: null, franchiseQid: null, embedding: new Float32Array([1]) }, score }) as Scored;
    const pool = [at('Q1', 2015, 0.9), at('Q2', 2012, 0.8), at('Q3', 2019, 0.7), at('Q4', 1995, 0.6), at('Q5', 1999, 0.5), at('Q6', 2001, 0.4), at('Q7', 1960, 0.3)];
    expect(selectDiverse(pool, 5, DEFAULT_WEIGHTS).map((s) => s.candidate.id)).toEqual(['Q1', 'Q2', 'Q4', 'Q5', 'Q7']);
    expect(selectDiverse(pool, 5, { ...DEFAULT_WEIGHTS, maxPerEra: Infinity }).map((s) => s.candidate.id)).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);
  });

  it('holds 2 of every 5 picks: a list of 10 keeps its first 5 as a list of 5 and takes up to 4 of one band', () => {
    const at = (id: string, year: number, score: number) => ({ candidate: { ...fixtureCandidates[0]!, id, year, primaryGenre: id, seriesQid: null, franchiseQid: null, embedding: new Float32Array([1]) }, score }) as Scored;
    const recent = Array.from({ length: 8 }, (_, i) => at(`Q${i + 1}`, 2011 + i, 0.9 - i / 100));
    const older = [at('Q20', 1995, 0.5), at('Q21', 1980, 0.4), at('Q22', 1960, 0.3), at('Q23', 1999, 0.2), at('Q24', 1975, 0.1)];
    const ten = selectDiverse([...recent, ...older], 10, DEFAULT_WEIGHTS).map((s) => s.candidate.id);
    expect(ten.slice(0, 5)).toEqual(selectDiverse([...recent, ...older], 5, DEFAULT_WEIGHTS).map((s) => s.candidate.id));
    expect(ten.slice(0, 5)).toEqual(['Q1', 'Q2', 'Q20', 'Q21', 'Q22']);
    expect(ten.filter((id) => recent.some((r) => r.candidate.id === id))).toHaveLength(4);
  });

  for (const [name, films, source] of [
    ['zero-shot', fixtureCandidates, fixtureSource],
    ['tagged', fixtureTaggedCandidates, fixtureTaggedSource],
  ] as const) {
    it(`keeps every bare mood and every band count of 3 or 4 stated bands at 2 or fewer per band (${name} fixture)`, async () => {
      const year = new Map(films.map((c) => [c.id, c.year]));
      for (const m of MOODS) {
        for (const profile of [{}, answers(['classics', '1970s_80s', '2010s_now']), answers([...ERA_IDS])]) {
          const { items } = await recommend(input({ moodId: m.id }, profile), { source: source() });
          expect(bandCounts(items.map((i) => year.get(i.filmId)!)), m.id).toBeLessThanOrEqual(2);
        }
      }
    });
  }

  it('is off when the request bounds the years or names a person, and on an implicit request when the answers name 1 or 2 bands', async () => {
    const off = (req: Parameters<typeof input>[0], profile = {}) => requestCaps(input(req, profile), DEFAULT_WEIGHTS).maxPerEra;
    expect(off({ moodId: 'tense' })).toBe(2);
    expect(off({ years: { from: 1990, to: 1999 } })).toBe(Infinity);
    expect(off({ seed: { filmId: 'Q1', modifiers: ['newer'] } })).toBe(Infinity);
    expect(off({ seed: { filmId: 'Q1', modifiers: ['lighter'] } })).toBe(2);
    expect(off({ onlyIds: ['Q1'] })).toBe(Infinity);
    expect(off({ moodId: 'tense' }, answers(['2010s_now']))).toBe(Infinity);
    expect(off({ moodId: 'tense' }, answers(['classics', '2010s_now']))).toBe(Infinity);
    expect(off({ moodId: 'tense' }, answers(['classics', '1970s_80s', '2010s_now']))).toBe(2);
    expect(off({ moodId: 'tense' }, answers([...ERA_IDS]))).toBe(2);
    // The answers leave an explicit request as it was.
    expect(off({ moodId: 'tense', namesTopic: true }, answers(['2010s_now']))).toBe(2);
    // A decade request keeps every pick in one band.
    const year = new Map(fixtureCandidates.map((c) => [c.id, c.year]));
    const { items } = await recommend(input({ years: { from: 1990, to: 2009 } }), { source: fixtureSource() });
    expect(bandCounts(items.map((i) => year.get(i.filmId)!))).toBeGreaterThan(2);
  });
});
