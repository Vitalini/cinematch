import { describe, expect, it } from 'vitest';
import { NO_RULE, type Suitability } from '../age.ts';
import { buildFilters, passesFilters } from '../filters.ts';
import { inputHash, recommend } from '../recommend.ts';
import type { Candidate, RecommendRequest } from '../types.ts';
import { byTitle, fixtureTaggedCandidates, fixtureTaggedSource, input } from './fixture-source.ts';

const passes = (c: Candidate, suitability: Suitability, request: Partial<RecommendRequest> = {}) => passesFilters(c, buildFilters(input(request, { suitability })));
const filmOf = (title: string) => fixtureTaggedCandidates.find((c) => c.id === byTitle(title))!;
const untagged = (c: Candidate): Candidate => ({ ...c, tagged: false, mood: { ...c.mood!, family: null, ageMin: null, known: null } });
const SINCE = '2022-06-01';
const TEEN: Suitability = { ...NO_RULE, teenAge: 17, untaggedBefore: SINCE };

describe('a suitability rule on the profile', () => {
  it('keeps to films for children under `kids`, whatever company the request names', () => {
    for (const request of [{ company: 'solo' }, { company: undefined }] as const) {
      expect(passes(filmOf('The Shining'), { ...NO_RULE, kids: true }, request)).toBe(false);
      expect(passes(filmOf('My Neighbor Totoro'), { ...NO_RULE, kids: true }, request)).toBe(true);
    }
    expect(passes(filmOf('The Shining'), NO_RULE, { company: 'kids' })).toBe(false);
  });

  it('takes the place of the rule for the year of birth', () => {
    const viewer = { birthYear: 2015, refYear: 2024 };
    const filters = buildFilters(input({}, { viewer, suitability: { ...NO_RULE, teenAge: 16 } }));
    expect(filters).toMatchObject({ kids: false, childAge: null, teenAge: 16 });
  });

  it('only filters: a film that passes with it has the same score without it', async () => {
    const some = fixtureTaggedCandidates.filter((c) => passes(c, TEEN));
    const source = fixtureTaggedSource(some);
    const picks = async (suitability?: Suitability) => (await recommend(input({ moodId: 'cozy', k: 10 }, { suitability }), { source })).items;
    const without = new Map((await picks()).map((i) => [i.filmId, i.score]));
    const both = (await picks(TEEN)).filter((i) => without.has(i.filmId));
    expect(both.length).toBeGreaterThan(0);
    for (const i of both) expect(i.score).toBe(without.get(i.filmId));
  });
});

describe('films without tags under `untaggedBefore`', () => {
  const plain = { ...untagged(filmOf('Chef')), minAge: 13 };
  const cases: Array<[string, Partial<Candidate>, boolean]> = [
    ['the day before', { releaseDate: '2022-05-31' }, true],
    ['the day itself', { releaseDate: SINCE }, false],
    ['a day to come', { releaseDate: '2031-03-01' }, false],
    ['only the year of that day', { releaseDate: '2022-01-01' }, false],
    ['only the year before it', { releaseDate: '2021-01-01' }, true],
    ['no date but an old year', { releaseDate: null, year: 2014 }, true],
    ['no date and the year of that day', { releaseDate: null, year: 2022 }, false],
    ['no date and no year', { releaseDate: null, year: null }, false],
  ];
  it.each(cases)('%s', (_, date, shown) => {
    expect(passes({ ...plain, ...date }, TEEN)).toBe(shown);
    expect(passes({ ...plain, ...date }, { ...TEEN, untaggedBefore: undefined })).toBe(true);
  });

  it('keeps a tagged film, and holds with kids where no other rule applies', () => {
    const totoro = { ...filmOf('My Neighbor Totoro'), releaseDate: '2023-01-02' };
    const bare = { ...untagged(totoro), mood: { ...untagged(totoro).mood!, axes: { tone: 0, pace: 0.5, intensity: 0, complexity: 0 } } };
    const rule = { ...NO_RULE, untaggedBefore: SINCE };
    expect(passes(totoro, rule, { company: 'kids' })).toBe(true);
    expect(passes(bare, NO_RULE, { company: 'kids' })).toBe(true);
    expect(passes(bare, rule, { company: 'kids' })).toBe(false);
    // An adult with no children asks for no rule, so the film stays.
    expect(passes(bare, rule)).toBe(true);
  });

  it('changes neither the filters nor the input hash when it is not set', () => {
    expect(buildFilters(input({ company: 'kids' }))).not.toHaveProperty('untaggedBefore');
    expect(inputHash(input({}, { suitability: undefined }))).toBe(inputHash(input()));
  });
});
