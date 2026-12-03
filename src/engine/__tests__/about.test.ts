import { describe, expect, it } from 'vitest';
import { activeNeverGenres, eraOf, implicitRequest, neverOk, presetCompany, requestCompany, statedPrior, withinCeiling } from '../about.ts';
import { normaliseAxis } from '../moods.ts';
import { companyLean } from '../score.ts';
import type { Candidate, RecommendRequest, StatedTaste } from '../types.ts';
import { DEFAULT_WEIGHTS } from '../weights.ts';

const NONE: StatedTaste = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
/** A film at an intensity level of 1-5, or without a mood row. */
const film = (genres: string[], level: number | null): Pick<Candidate, 'mood' | 'genres'> => ({
  genres,
  mood: level == null ? null : { axes: { tone: 0.5, pace: 0.5, intensity: normaliseAxis(level), complexity: 0.5 }, fits: {}, familyOk: false, family: null, ageMin: null, known: null },
});
/** A request that names no company unless `r` does. */
const request = (r: Partial<RecommendRequest>): RecommendRequest => ({ ...r });

describe('eras', () => {
  it('puts each year in exactly one era, and an unknown year in none', () => {
    expect([1969, 1970, 1989, 1990, 2009, 2010, 2026].map(eraOf)).toEqual(['classics', '1970s_80s', '1970s_80s', '1990s_2000s', '1990s_2000s', '2010s_now', '2010s_now']);
    expect(eraOf(null)).toBeNull();
  });
});

describe('the intensity ceiling', () => {
  it('keeps levels 1-2 under Gentle and 1-4 under Some tension', () => {
    expect([2, 3].map((l) => withinCeiling(film(['drama'], l), 'gentle'))).toEqual([true, false]);
    expect([4, 5].map((l) => withinCeiling(film(['drama'], l), 'some_tension'))).toEqual([true, false]);
  });

  it('judges a film without a mood row by its genres', () => {
    expect(withinCeiling(film(['comedy'], null), 'gentle')).toBe(true);
    expect(withinCeiling(film(['comedy', 'crime'], null), 'gentle')).toBe(false);
    expect(withinCeiling(film(['drama'], null), 'gentle')).toBe(false);
    expect(withinCeiling(film(['drama'], null), 'some_tension')).toBe(true);
    expect(withinCeiling(film(['horror'], null), 'some_tension')).toBe(false);
  });
});

describe('implicit requests', () => {
  const v = new Float32Array([1, 0]);
  it('are a mood or feel words with no topic', () => {
    expect(implicitRequest(request({ moodId: 'cozy' }))).toBe(true);
    expect(implicitRequest(request({ queryVector: v, axisTarget: { pace: 0, tone: 1 } }))).toBe(true);
  });

  it('are not a seed, a genre list or text that names a topic', () => {
    expect(implicitRequest(request({ seed: { filmId: 'Q1', modifiers: [] } }))).toBe(false);
    expect(implicitRequest(request({ queryVector: v, genres: ['horror'] }))).toBe(false);
    expect(implicitRequest(request({ moodId: 'scary', queryVector: v, namesTopic: true }))).toBe(false);
  });
});

describe('never genres', () => {
  it('stay active unless the text names them, the genre filter holds them or the seed has them', () => {
    const stated = { ...NONE, neverGenres: ['horror', 'thriller', 'romance', 'comedy'] };
    const r = request({ namedGenres: ['horror'], genres: ['thriller'] });
    expect(activeNeverGenres(stated, r, ['romance', 'drama'])).toEqual(['comedy']);
    expect(activeNeverGenres(stated, request({}), [])).toEqual(stated.neverGenres);
  });

  it('fail a film with an active never genre, also when it has a genre the request names', () => {
    const horrorThriller = { genres: ['horror', 'thriller'] };
    const stated = { ...NONE, neverGenres: ['thriller'] };
    const ok = (r: RecommendRequest, seedGenres: string[] = []) => neverOk(horrorThriller, { neverGenres: new Set(activeNeverGenres(stated, r, seedGenres)) });
    expect(ok(request({ namedGenres: ['horror'], genres: ['horror'] }))).toBe(false);
    expect(ok(request({ namedGenres: ['horror', 'thriller'] }))).toBe(true);
    expect(ok(request({ genres: ['thriller'] }))).toBe(true);
  });

  it('are lifted by a seed only for its own genres', () => {
    const stated = { ...NONE, neverGenres: ['horror', 'thriller'] };
    const seed = { filmId: 'Q1', modifiers: [] };
    const ok = (genres: string[], seedGenres: string[]) => neverOk({ genres }, { neverGenres: new Set(activeNeverGenres(stated, request({ seed }), seedGenres)) });
    expect(ok(['horror'], ['horror', 'drama'])).toBe(true);
    expect(ok(['horror', 'thriller'], ['horror', 'drama'])).toBe(false);
    expect(ok(['thriller'], ['drama'])).toBe(false);
  });
});

describe('stated priors', () => {
  const loved = { ...NONE, lovedGenres: ['comedy'] };
  const weightAt = (ratedCount: number) => statedPrior(loved, request({ moodId: 'cozy' }), ratedCount, { ...DEFAULT_WEIGHTS, aboutGenre: 1 })!.genreWeight;

  it('fade as ratings arrive: whole at none, half at ten, a quarter at thirty', () => {
    expect([0, 10, 30].map(weightAt)).toEqual([1, 0.5, 0.25]);
    for (let n = 0; n < 60; n++) expect(weightAt(n + 1)).toBeLessThan(weightAt(n));
  });

  it('apply to implicit requests with an answer that acts', () => {
    expect(statedPrior(loved, request({ seed: { filmId: 'Q1', modifiers: [] } }), 0, DEFAULT_WEIGHTS)).toBeNull();
    expect(statedPrior({ ...NONE, watchWith: ['alone'], intensity: 'anything' }, request({ moodId: 'cozy' }), 0, DEFAULT_WEIGHTS)).toBeNull();
    expect(statedPrior({ ...NONE, watchWith: ['kids'] }, request({ moodId: 'cozy', company: 'couple' }), 0, DEFAULT_WEIGHTS)).toBeNull();
  });

  it('give kids half the lean beside other company on a request that names no company, and never fade it', () => {
    const kidsWeight = (watchWith: StatedTaste['watchWith'], ratedCount = 0) => statedPrior({ ...NONE, watchWith }, request({ moodId: 'cozy' }), ratedCount, { ...DEFAULT_WEIGHTS, aboutKids: 1 })?.kidsWeight;
    expect([kidsWeight(['partner', 'kids']), kidsWeight(['partner', 'kids'], 40), kidsWeight(['alone', 'kids'])]).toEqual([0.5, 0.5, 0.5]);
    expect(kidsWeight(['partner'])).toBe(0);
    expect(statedPrior({ ...NONE, watchWith: ['alone', 'kids'] }, request({ moodId: 'cozy', namesTopic: true }), 0, DEFAULT_WEIGHTS)).toBeNull();
  });

  it('lean by company: none named leans every answer, couple the partner only, kids and a named solo nothing', () => {
    const lean = (watchWith: StatedTaste['watchWith'], company?: RecommendRequest['company']) => {
      const prior = statedPrior({ ...NONE, watchWith }, request({ moodId: 'cozy', company }), 0, DEFAULT_WEIGHTS);
      return prior && { watchWith: prior.watchWith, kidsWeight: prior.kidsWeight };
    };
    const half = DEFAULT_WEIGHTS.aboutKids / 2;
    expect(lean(['partner', 'kids'])).toEqual({ watchWith: ['partner', 'kids'], kidsWeight: half });
    expect(lean(['friends'])).toEqual({ watchWith: ['friends'], kidsWeight: 0 });
    expect(lean(['partner'])).toEqual({ watchWith: ['partner'], kidsWeight: 0 });
    expect(lean(['kids'])).toBeNull();
    expect(lean(['kids'], 'solo')).toBeNull();
    expect(lean(['partner', 'kids'], 'solo')).toBeNull();
    expect(lean(['friends'], 'solo')).toBeNull();
    expect(lean(['partner', 'kids'], 'couple')).toEqual({ watchWith: ['partner'], kidsWeight: 0 });
    expect(lean(['friends', 'kids'], 'couple')).toBeNull();
    expect(lean(['partner', 'kids'], 'kids')).toBeNull();
  });
});

describe('the company preset', () => {
  it('takes the one company the answers give, and solo for several answers or none', () => {
    expect(presetCompany(['kids'])).toBe('kids');
    expect(presetCompany(['partner'])).toBe('couple');
    expect(presetCompany(['alone'])).toBe('solo');
    expect(presetCompany(['friends'])).toBe('solo');
    expect(presetCompany(['kids', 'partner'])).toBe('solo');
    expect(presetCompany(['alone', 'kids'])).toBe('solo');
    expect(presetCompany([])).toBe('solo');
  });

  it('gives way to the company a request names', () => {
    const kidsOnly = { ...NONE, watchWith: ['kids'] as const };
    expect(requestCompany(request({}), kidsOnly)).toBe('kids');
    expect(requestCompany(request({ company: 'solo' }), kidsOnly)).toBe('solo');
    expect(requestCompany(request({ company: 'couple' }), kidsOnly)).toBe('couple');
    expect(requestCompany(request({}), undefined)).toBe('solo');
  });
});

describe('the watch-company lean', () => {
  const axes = (tone: number, pace: number) => ({ tone, pace, intensity: 0.5, complexity: 0.5 });
  const at = (tone: number, pace: number): Pick<Candidate, 'mood'> => ({ mood: { axes: axes(tone, pace), fits: {}, familyOk: false, family: null, ageMin: null, known: null } });

  it('lifts lighter films for a partner and livelier ones for friends; alone and kids add none here', () => {
    expect([at(0, 0.5), at(1, 0.5)].map((c) => companyLean(c, ['partner']))).toEqual([0.5, -0.5]);
    expect([at(0.5, 0), at(0.5, 1)].map((c) => companyLean(c, ['friends']))).toEqual([-0.5, 0.5]);
    expect(companyLean(at(0, 1), ['alone'])).toBe(0);
    expect(companyLean(at(0, 1), ['kids'])).toBe(0);
  });

  it('takes the mean over the answers, alone and kids counting as no lean', () => {
    expect(companyLean(at(0, 0.5), ['partner', 'kids'])).toBe(0.25);
    expect(companyLean(at(0, 0.5), ['alone', 'partner'])).toBe(0.25);
  });

  it('gives no tone or pace lean to a film without a mood row', () => {
    expect(companyLean({ mood: null }, ['partner', 'friends'])).toBe(0);
  });
});
