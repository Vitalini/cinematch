import { describe, expect, it } from 'vitest';
import { buildFilters, childOk, familyFilm, passesFilters } from '../filters.ts';
import { CLOSE_MOODS, fitsMood } from '../mmr.ts';
import { normaliseAxis } from '../moods.ts';
import { recommend } from '../recommend.ts';
import type { Candidate, MoodId, RecommendInput, RecommendResult } from '../types.ts';
import { fixtureCandidates, fixtureSource, fixtureTaggedCandidates, fixtureTaggedSource, input } from './fixture-source.ts';

/** A film with genre buckets, a rating age, an intensity level of 1-5 and a tag row (or none). */
function film(genres: string[], minAge: number | null, intensity: number, tag: { family: boolean; age: number; known: boolean } | null): Candidate {
  const axes = { tone: normaliseAxis(2), pace: 0.5, intensity: normaliseAxis(intensity), complexity: 0.5 };
  const mood = tag ? { family: tag.family, ageMin: tag.age, known: tag.known } : { family: null, ageMin: null, known: null };
  return { ...fixtureTaggedCandidates[0]!, genres, minAge, mood: { axes, fits: {}, familyOk: false, ...mood } };
}
const familyKnown = (age: number) => ({ family: true, age, known: true });

describe('the tag age under the child rule', () => {
  it('hides a film above the age of the child, also when its row holds no family flag', () => {
    const half = (age: number | null) => {
      const c = film(['family'], 0, 2, null);
      return { ...c, mood: { ...c.mood!, ageMin: age } };
    };
    expect(childOk(half(12), 11)).toBe(false);
    expect(childOk(half(12), 12)).toBe(true);
    expect(childOk(half(null), 7)).toBe(true);
  });
});

describe('the With-kids rule', () => {
  it('admits a tagged film made for families at PG or younger, known or with a second sign, below intensity 5', () => {
    expect(familyFilm(film(['comedy'], null, 2, familyKnown(6)))).toBe(true);
    // The tone or intensity level-4 cut is dropped for tagged films; level 5 stays out.
    expect(familyFilm(film(['comedy'], null, 4, familyKnown(6)))).toBe(true);
    expect(familyFilm(film(['comedy'], null, 5, familyKnown(6)))).toBe(false);
    // Tagged from the plot alone: it needs a family bucket or a G or PG rating.
    expect(familyFilm(film(['comedy'], null, 2, { family: true, age: 6, known: false }))).toBe(false);
    expect(familyFilm(film(['family'], null, 2, { family: true, age: 6, known: false }))).toBe(true);
    expect(familyFilm(film(['comedy'], 8, 2, { family: true, age: 6, known: false }))).toBe(true);
    // A G rating alone no longer admits a tagged film.
    expect(familyFilm(film(['drama'], 0, 2, { family: false, age: 0, known: true }))).toBe(false);
    expect(familyFilm(film(['family'], 17, 2, familyKnown(6)))).toBe(false);
    expect(familyFilm(film(['family', 'war'], null, 2, familyKnown(6)))).toBe(false);
    expect(familyFilm(film(['family'], null, 2, familyKnown(10)))).toBe(false);
  });

  it('keeps a one-year margin below PG on the estimated age: 7 in, 8 out, whatever the rating', () => {
    expect(familyFilm(film(['family'], null, 3, familyKnown(7)))).toBe(true);
    expect(familyFilm(film(['family'], 8, 3, familyKnown(7)))).toBe(true);
    expect(familyFilm(film(['family'], null, 3, familyKnown(8)))).toBe(false);
    expect(familyFilm(film(['family'], 8, 3, familyKnown(8)))).toBe(false);
    expect(familyFilm(film(['family'], 0, 3, familyKnown(8)))).toBe(false);
  });

  it('keeps the untagged rule for a film without tags', () => {
    expect(familyFilm(film(['animation', 'fantasy'], null, 2, null))).toBe(false);
    expect(familyFilm(film(['animation', 'fantasy'], 8, 2, null))).toBe(true);
    expect(familyFilm(film(['drama'], 0, 2, null))).toBe(true);
    expect(familyFilm(film(['family'], null, 4, null))).toBe(false);
  });
});

describe('the child rule', () => {
  const nonFamily10 = film(['comedy'], null, 3, { family: false, age: 10, known: true });
  it('reads the age at 10 to 12 and asks for a family film under 10', () => {
    expect(childOk(nonFamily10, 11)).toBe(true);
    expect(childOk(nonFamily10, 7)).toBe(false);
    expect(childOk(film(['comedy'], null, 3, familyKnown(6)), 7)).toBe(true);
    expect(childOk(film(['comedy'], null, 3, { family: true, age: 6, known: false }), 7)).toBe(false);
  });

  it('takes the higher of the tag age and the rating age, vetoes horror and war and intensity 5 at every age', () => {
    expect(childOk(film(['war'], null, 3, { family: false, age: 10, known: true }), 11)).toBe(false);
    expect(childOk(film(['comedy'], 13, 3, { family: false, age: 10, known: true }), 11)).toBe(false);
    expect(childOk(film(['comedy'], null, 5, { family: false, age: 10, known: true }), 12)).toBe(false);
    expect(childOk(film(['family'], 8, 3, familyKnown(9)), 8)).toBe(false);
  });

  it('reads the viewer age itself, not the With-kids margin: a tag age of 8 passes from age 8', () => {
    expect(childOk(film(['family'], null, 3, familyKnown(8)), 7)).toBe(false);
    expect(childOk(film(['family'], null, 3, familyKnown(8)), 8)).toBe(true);
    expect(childOk(film(['family'], 8, 3, familyKnown(8)), 8)).toBe(true);
    expect(childOk(film(['family'], null, 3, familyKnown(7)), 7)).toBe(true);
    expect(childOk(film(['comedy'], null, 3, { family: false, age: 8, known: true }), 11)).toBe(true);
  });

  it('keeps the untagged rule, and from 10 admits a rated film at the age without horror or war', () => {
    expect(childOk(film(['drama'], 8, 3, null), 7)).toBe(false);
    expect(childOk(film(['drama'], 8, 3, null), 11)).toBe(true);
    expect(childOk(film(['drama', 'horror'], 8, 3, null), 11)).toBe(false);
    expect(childOk(film(['drama'], 13, 3, null), 12)).toBe(false);
    expect(childOk(film(['family'], null, 2, null), 7)).toBe(true);
  });
});

describe('a fresh-lane film without committed tags', () => {
  /** A family film rated PG that the untagged rules admit at every age, in the fresh lane. */
  const untagged: Candidate = { ...film(['family'], 8, 2, null), lane: 'fresh', tagged: false };
  const withTag: Candidate = { ...film(['family'], 8, 2, familyKnown(6)), lane: 'fresh', tagged: true };
  const withKids = input({ company: 'kids' });
  /** A viewer whose age floor is `age`. */
  const aged = (age: number) => input({}, { viewer: { birthYear: 2026 - age - 1, refYear: 2026 } });
  const passes = (c: Candidate, req: RecommendInput) => passesFilters(c, buildFilters(req));

  it('is left out with kids; with a tag it follows the kids rules', () => {
    expect(passes(untagged, withKids)).toBe(false);
    expect(passes(withTag, withKids)).toBe(true);
    expect(passes({ ...film(['family'], 8, 2, familyKnown(10)), lane: 'fresh', tagged: true }, withKids)).toBe(false);
  });

  it('is left out for a viewer under 18, and shown to an adult and to a viewer without a year of birth', () => {
    for (const age of [7, 11, 13, 17]) expect(passes(untagged, aged(age)), `age ${age}`).toBe(false);
    expect(passes(withTag, aged(17))).toBe(true);
    expect(passes(untagged, aged(18))).toBe(true);
    expect(passes(untagged, input())).toBe(true);
  });

  it('counts as untagged with a family flag but no age', () => {
    const half: Candidate = { ...untagged, mood: { ...untagged.mood!, family: true, known: true } };
    expect(passes(half, withKids)).toBe(false);
    expect(passes(half, aged(17))).toBe(false);
  });

  it('stays out after its release window ends, and outside the lane follows the rules for untagged films', () => {
    expect(passes({ ...untagged, releaseDate: '1990-05-01' }, withKids)).toBe(false);
    for (const req of [withKids, aged(7), aged(17)]) expect(passes({ ...untagged, lane: null }, req)).toBe(true);
  });
});

/** Checks a kids fill: the films that fit `moodId` first, then films that fit its close moods, each labelled, all in the kids pool. */
function expectFill(result: RecommendResult, films: readonly Candidate[], moodId: MoodId): void {
  const byId = new Map(films.map((c) => [c.id, c]));
  const fitting = films.filter((c) => familyFilm(c) && fitsMood(c, moodId));
  expect(fitting.length).toBeLessThan(5);
  expect(result.kidsFill).toBeDefined();
  const { fit, moods } = result.kidsFill!;
  expect(fit).toBe(Math.min(fitting.length, result.items.length));
  for (const item of result.items.slice(0, fit)) expect(fitsMood(byId.get(item.filmId)!, moodId)).toBe(true);
  const rest = result.items.slice(fit).map((item) => ({ item, close: item.reasons.find((r) => r.kind === 'close_mood') }));
  // A film that fits no close mood carries no label, and comes after those that do.
  const fill = rest.filter((r) => r.close);
  expect(rest.slice(0, fill.length)).toEqual(fill);
  for (const { item } of rest.slice(fill.length)) expect(CLOSE_MOODS[moodId].some((m) => fitsMood(byId.get(item.filmId)!, m))).toBe(false);
  expect(fill.length).toBeGreaterThan(0);
  for (const { item, close } of fill) {
    expect(close?.kind === 'close_mood' && CLOSE_MOODS[moodId].includes(close.moodId)).toBe(true);
    if (close?.kind === 'close_mood') expect(fitsMood(byId.get(item.filmId)!, close.moodId)).toBe(true);
    expect(item.reasons.some((r) => r.kind === 'mood_match')).toBe(false);
  }
  expect(moods).toEqual([...new Set(fill.map(({ close }) => (close?.kind === 'close_mood' ? close.moodId : null)))]);
  for (const item of result.items) expect(familyFilm(byId.get(item.filmId)!)).toBe(true);
}

describe('the kids fill', () => {
  it('shows the films that fit the mood with kids first, then films that fit its close moods, labelled', async () => {
    expectFill(await recommend(input({ moodId: 'funny', company: 'kids' }), { source: fixtureTaggedSource() }), fixtureTaggedCandidates, 'funny');
    expectFill(await recommend(input({ moodId: 'scary', company: 'kids' }), { source: fixtureSource() }), fixtureCandidates, 'scary');
  });

  it('lets the "About you" answers choose the lead and the eras when no film fits the mood or a close one', async () => {
    const family = fixtureTaggedCandidates.find((c) => familyFilm(c) && c.mood != null)!;
    const mood = (intensity: number) => ({ ...family.mood!, fits: {}, axes: { ...family.mood!.axes, intensity } });
    const told = (n: number, year: number, qualityPct: number, intensity: number): Candidate => ({ ...family, id: `Q70000${n}`, year, qualityPct, primaryGenre: `g${n}`, seriesQid: null, franchiseQid: null, mood: mood(intensity) });
    const outside = [0, 1, 2, 3, 4].map((n) => told(n, 1940 + n * 10, 0.95, 0.75));
    const inside = [5, 6, 7, 8].map((n) => told(n, n % 2 ? 2015 : 1995, 0.2, 0.25));
    const asked = input({ moodId: 'scary', company: 'kids' }, { stated: { watchWith: [], lovedGenres: [], neverGenres: [], eras: ['1990s_2000s', '2010s_now'], intensity: 'some_tension' } });
    const { items, kidsFill } = await recommend(asked, { source: fixtureSource([...outside, ...inside]) });
    const ids = items.map((i) => i.filmId);
    expect(kidsFill).toEqual({ fit: 0, moods: [] });
    expect(ids).toHaveLength(5);
    expect(inside.map((c) => c.id)).toContain(ids[0]);
    expect(ids).toEqual(expect.arrayContaining(inside.map((c) => c.id)));
  });

  it('leaves a request without a kids rule, and a mood with enough fitting films, as it was', async () => {
    expect((await recommend(input({ moodId: 'scary' }), { source: fixtureTaggedSource() })).kidsFill).toBeUndefined();
    const cozy = fixtureCandidates.find((c) => familyFilm(c) && fitsMood(c, 'cozy'))!;
    const five = [1, 2, 3, 4, 5].map((n) => ({ ...cozy, id: `Q90000${n}` }));
    expect((await recommend(input({ moodId: 'cozy', company: 'kids' }), { source: fixtureSource([...fixtureCandidates, ...five]) })).kidsFill).toBeUndefined();
  });
});
