import { describe, expect, it } from 'vitest';
import { requestCaps, selectDiverse, SEED_SERIES_MAX, sharedMoodFirst } from '../mmr.ts';
import { recommend } from '../recommend.ts';
import { AUDIENCE_PENALTY, audienceAge, round6, SEED_AXIS_SHARE, scoreCandidate, scoringContext, TAGGED_SEED_AXIS_SHARE, topMoods, type Scored } from '../score.ts';
import type { Candidate, MoodId } from '../types.ts';
import { DEFAULT_WEIGHTS } from '../weights.ts';
import { byTitle, fixtureCandidates, fixtureTaggedCandidates, fixtureTaggedSource, input } from './fixture-source.ts';

const tagged = (title: string) => fixtureTaggedCandidates.find((c) => c.id === byTitle(title))!;
const like = (seed: Candidate) => input({ seed: { filmId: seed.id, modifiers: [] } });

describe('the seed rules of a tagged seed', () => {
  const paddington = tagged('Paddington 2');

  it('apply to a tagged seed only: axis share, audience age and the seed series', () => {
    expect(scoringContext(like(paddington), DEFAULT_WEIGHTS, paddington).seedAxisShare).toBe(TAGGED_SEED_AXIS_SHARE);
    expect(scoringContext(like(paddington), DEFAULT_WEIGHTS, paddington).seedAudience).toBe(audienceAge(paddington));
    const zeroShot = fixtureCandidates.find((c) => c.id === paddington.id)!;
    expect(scoringContext(like(zeroShot), DEFAULT_WEIGHTS, zeroShot)).toMatchObject({ seedAxisShare: SEED_AXIS_SHARE, seedAudience: null });
    expect(requestCaps(like(paddington), DEFAULT_WEIGHTS, paddington).seedSeries).toBe(paddington.seriesQid ?? paddington.franchiseQid);
    expect(requestCaps(like(zeroShot), DEFAULT_WEIGHTS, zeroShot).seedSeries).toBeUndefined();
  });

  it('"like Paddington 2" puts no film more than 4 years older in audience above a family film of equal score', async () => {
    const ctx = scoringContext(like(paddington), DEFAULT_WEIGHTS, paddington);
    const totoro = tagged('My Neighbor Totoro');
    const older = { ...totoro, id: 'Q999999001', mood: { ...totoro.mood!, ageMin: audienceAge(paddington) + 5 } };
    const [a, b] = [scoreCandidate(totoro, ctx), scoreCandidate(older, ctx)];
    expect(a.components.audience).toBe(0);
    expect(b.components.audience).toBe(-AUDIENCE_PENALTY);
    expect(b.score).toBe(round6(a.score - AUDIENCE_PENALTY));
    const { items } = await recommend(like(paddington), { source: fixtureTaggedSource() });
    for (const item of items) {
      const c = fixtureTaggedCandidates.find((f) => f.id === item.filmId)!;
      expect(item.components.audience).toBe(audienceAge(c) > audienceAge(paddington) + 4 ? -AUDIENCE_PENALTY : 0);
    }
  });

  const at = (id: string, score: number, moods: MoodId[], series: string | null = null): Scored =>
    ({
      candidate: { ...fixtureTaggedCandidates[0]!, id, year: null, primaryGenre: id, seriesQid: series, franchiseQid: null, embedding: new Float32Array([1]), mood: { ...fixtureTaggedCandidates[0]!.mood!, fits: Object.fromEntries(moods.map((m, i) => [m, 1 - i / 10])) } },
      score,
    }) as Scored;

  it("takes at most one film of the seed's series", () => {
    const seed = at('Q1', 1, ['cozy'], 'Q500').candidate;
    const pool = [at('Q2', 0.9, ['cozy'], 'Q500'), at('Q3', 0.8, ['cozy'], 'Q500'), at('Q4', 0.7, ['cozy']), at('Q5', 0.6, ['cozy']), at('Q6', 0.5, ['cozy']), at('Q7', 0.4, ['cozy'])];
    const caps = { ...DEFAULT_WEIGHTS, seedSeries: 'Q500' };
    expect(SEED_SERIES_MAX).toBe(1);
    expect(selectDiverse(pool, 5, caps).map((s) => s.candidate.id)).toEqual(['Q2', 'Q4', 'Q5', 'Q6', 'Q7']);
    expect(selectDiverse(pool, 5, DEFAULT_WEIGHTS).map((s) => s.candidate.id)).toEqual(['Q2', 'Q3', 'Q4', 'Q5', 'Q6']);
    expect(topMoods(seed)).toEqual(['cozy']);
  });

  it('ranks a film with no shared mood after the films with one, and fills with the rest by score', () => {
    const seed = at('Q1', 1, ['cozy', 'funny', 'feel_good']).candidate;
    const pool = [at('Q2', 0.9, ['scary', 'tense', 'dark_gritty']), at('Q3', 0.8, ['funny', 'epic']), at('Q4', 0.7, ['moving', 'feel_good']), at('Q5', 0.6, ['epic', 'tense', 'moving', 'cozy']), at('Q6', 0.5, ['epic']), at('Q7', 0.4, [])];
    // Q5 has cozy fourth, outside its top 3.
    expect(sharedMoodFirst(pool, seed, 5, DEFAULT_WEIGHTS).map((s) => s.candidate.id)).toEqual(['Q3', 'Q4', 'Q2', 'Q5', 'Q6']);
  });

  it('"like Paddington 2" lists every film that shares a top mood with the seed before any that does not', async () => {
    const seedMoods = topMoods(paddington);
    const { items } = await recommend(like(paddington), { source: fixtureTaggedSource() });
    const shares = items.map((i) => topMoods(fixtureTaggedCandidates.find((f) => f.id === i.filmId)!).some((m) => seedMoods.includes(m)));
    expect(shares.indexOf(false) === -1 || !shares.slice(shares.indexOf(false)).includes(true)).toBe(true);
    expect(shares.filter(Boolean).length).toBeGreaterThan(0);
  });
});
