import { describe, expect, it } from 'vitest';
import { eraOf } from '../about.ts';
import { keepStatedEras } from '../mmr.ts';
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
    const out = keepStatedEras(picked, pool, ['2010s_now'], { ...DEFAULT_WEIGHTS, maxPerGenre: 2 });
    // Q5 gives way to Q6; Q7 would be a third film of genre Q3, so Q4 gives way to Q8.
    expect(out.map((s) => s.candidate.id)).toEqual(['Q1', 'Q2', 'Q3', 'Q8', 'Q6']);
    expect(keepStatedEras(picked, picked, ['2010s_now'], DEFAULT_WEIGHTS).map((s) => s.candidate.id)).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);
  });
});
