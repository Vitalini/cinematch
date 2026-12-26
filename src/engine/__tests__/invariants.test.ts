import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildFilters, childOk, familyFilm, passesFilters, seriesCapKey, teenOk } from '../filters.ts';
import { ERA_IDS, eraOf, INTENSITIES, requestCompany, WATCH_WITH } from '../about.ts';
import { minorRule } from '../age.ts';
import { MOODS } from '../moods.ts';
import { rank, recommend } from '../recommend.ts';
import { CLOSE_MOODS, fitsMood, KIDS_FILL_BELOW, LEAD_POOL, MOOD_FIT_POOL, requestCaps, selectDiverse } from '../mmr.ts';
import { axisMatch, scoreCandidate, scoringContext } from '../score.ts';
import type { Candidate, CandidateSource, RecommendInput, RecommendResult, SeedModifier, StatedTaste } from '../types.ts';
import { catalogScale } from '../scale.ts';
import { normalize } from '../vector.ts';
import { DEFAULT_WEIGHTS, effectiveWeights, tasteAlpha, type Weights } from '../weights.ts';
import { byTitle, fixtureCandidates as fixtureFilms, fixtureSource, fixtureVector, input } from './fixture-source.ts';

const RUNS = { numRuns: 500 };
/** The fixture with every ninth film marked as a documentary, so the documentary filter is exercised. */
const fixtureCandidates = fixtureFilms.map((c, n) => (n % 9 === 0 ? { ...c, documentary: true } : c));
const ids = fixtureCandidates.map((c) => c.id);
const byId = new Map(fixtureCandidates.map((c) => [c.id, c]));
const source = fixtureSource(fixtureCandidates);

const vectorOf = fc.subarray(ids, { minLength: 1, maxLength: 3 }).map((sel) => {
  const sum = new Float32Array(fixtureVector(sel[0]!).length);
  for (const id of sel) fixtureVector(id).forEach((v, i) => (sum[i]! += v));
  return normalize(sum);
});
const idSet = fc.subarray(ids, { maxLength: 12 }).map((a) => new Set(a));
const GENRE_THEMES = ['action', 'comedy', 'drama', 'science_fiction', 'horror', 'thriller', 'romance', 'animation', 'documentary', 'crime', 'fantasy'];
/** Valid "About you" answers: at most five loved genres in any order, never genres apart from them. */
const arbStated: fc.Arbitrary<StatedTaste> = fc
  .record({
    watchWith: fc.subarray([...WATCH_WITH]),
    genres: fc.shuffledSubarray(GENRE_THEMES, { maxLength: 8 }),
    lovedCount: fc.integer({ min: 0, max: 5 }),
    eras: fc.subarray([...ERA_IDS]),
    intensity: fc.constantFrom(null, ...INTENSITIES),
  })
  .map(({ genres, lovedCount, ...rest }) => ({ ...rest, lovedGenres: genres.slice(0, lovedCount), neverGenres: genres.slice(lovedCount) }));

const arbInput: fc.Arbitrary<RecommendInput> = fc
  .record({
    moodId: fc.option(fc.constantFrom(...MOODS.map((m) => m.id)), { nil: undefined }),
    queryVector: fc.option(vectorOf, { nil: undefined }),
    axisTarget: fc.option(
      fc.record({ tone: fc.double({ min: 0, max: 1, noNaN: true }), pace: fc.double({ min: 0, max: 1, noNaN: true }), complexity: fc.double({ min: 0, max: 1, noNaN: true }) }, { requiredKeys: [] }),
      { nil: undefined },
    ),
    maxRuntimeMin: fc.option(fc.integer({ min: 70, max: 200 }), { nil: undefined }),
    company: fc.constantFrom('solo' as const, 'couple' as const, 'kids' as const, undefined),
    seed: fc.option(
      fc.record({ filmId: fc.constantFrom(...ids), modifiers: fc.subarray<SeedModifier>(['lighter', 'darker', 'shorter', 'faster', 'newer']) }),
      { nil: undefined, freq: 4 },
    ),
    k: fc.option(fc.integer({ min: 1, max: 10 }), { nil: undefined }),
    includeDocumentaries: fc.option(fc.boolean(), { nil: undefined }),
    genres: fc.option(fc.subarray(['drama', 'comedy', 'thriller', 'horror', 'science_fiction', 'romance'], { minLength: 1, maxLength: 2 }), { nil: undefined, freq: 4 }),
    lesserKnown: fc.option(fc.boolean(), { nil: undefined }),
    taste: fc.option(vectorOf, { nil: null }),
    ratedCount: fc.integer({ min: 0, max: 60 }),
    excludeIds: idSet,
    notThisIds: idSet,
    likedIds: idSet,
    viewer: fc.option(fc.record({ birthYear: fc.constantFrom(2016, 2013, 2012, 2010, 2008, 1990, 1960), refYear: fc.constant(2026) }), { nil: undefined }),
    stated: fc.option(arbStated, { nil: undefined }),
    namedGenres: fc.option(fc.subarray(GENRE_THEMES, { minLength: 1, maxLength: 2 }), { nil: undefined, freq: 4 }),
  })
  .map(({ taste, ratedCount, excludeIds, notThisIds, likedIds, viewer, stated, ...request }) => input(request, { taste, ratedCount, excludeIds, notThisIds, likedIds, viewer, stated }));

/** A bare mood-button request: a mood, no text, no seed, no genre. */
const arbMoodInput: fc.Arbitrary<RecommendInput> = fc
  .tuple(arbInput, fc.constantFrom(...MOODS.map((m) => m.id)))
  .map(([i, moodId]) => ({ ...i, request: { ...i.request, moodId, queryVector: undefined, axisTarget: undefined, seed: undefined, genres: undefined } }));

/** The fit score (the score without taste) a bare mood request needs to count as fitting well: the `MOOD_FIT_POOL`-th best among the eligible films. */
function fitFloor(i: RecommendInput, weights = DEFAULT_WEIGHTS): number {
  const ctx = scoringContext(i, weights);
  const filters = buildFilters(i, null);
  const fits = fixtureCandidates.filter((c) => passesFilters(c, filters)).map((c) => scoreCandidate(c, ctx).fitScore).sort((a, b) => b - a);
  return fits[Math.min(MOOD_FIT_POOL, fits.length) - 1] ?? -Infinity;
}

/**
 * Whether a film fits a bare mood well: within the `MOOD_FIT_POOL` best fit scores among the
 * eligible films or, with the kids lean, among the eligible family films. With stated eras or
 * "some tension" the lead rule reads the `LEAD_POOL` best instead.
 */
function fitsWell(i: RecommendInput, weights: typeof DEFAULT_WEIGHTS): (c: Candidate) => boolean {
  const ctx = scoringContext(i, weights);
  const filters = buildFilters(i, null);
  const eligible = fixtureCandidates.filter((c) => passesFilters(c, filters));
  const size = i.profile.stated?.eras.length || i.profile.stated?.intensity === 'some_tension' ? LEAD_POOL : MOOD_FIT_POOL;
  const floor = (films: readonly Candidate[]) => films.map((c) => scoreCandidate(c, ctx).fitScore).sort((a, b) => b - a)[Math.min(size, films.length) - 1] ?? -Infinity;
  const [mood, family] = [floor(eligible), ctx.stated?.kidsWeight ? floor(eligible.filter(familyFilm)) : Infinity];
  return (c) => scoreCandidate(c, ctx).fitScore >= mood || (familyFilm(c) && scoreCandidate(c, ctx).fitScore >= family);
}

const seedOf = (i: RecommendInput) => (i.request.seed ? (byId.get(i.request.seed.filmId) ?? null) : null);
const refsOf = (i: RecommendInput) => ({ seed: seedOf(i), liked: [...i.profile.likedIds].map((id) => byId.get(id)!) });

/** The films of one page: a list up to this long is short only when fewer films pass. */
const PAGE = 5;

function keepsCaps(items: readonly Candidate[], caps: Weights): boolean {
  const most = (key: (c: Candidate) => string | null) => Math.max(0, ...items.map((c) => (key(c) == null ? 0 : items.filter((o) => key(o) === key(c)).length)));
  // The era cap gives way first, also past the first page: era.test.ts checks that full lists keep it.
  return most(seriesCapKey) <= DEFAULT_WEIGHTS.maxPerSeries && most((c) => c.primaryGenre) <= caps.maxPerGenre;
}

/** Whether the series or the genre cap keeps a film off the list: the era cap never does when the list is short. */
function blockedByCap(c: Candidate, picked: readonly Candidate[], caps: Weights): boolean {
  const series = seriesCapKey(c);
  return (series != null && picked.filter((p) => seriesCapKey(p) === series).length >= caps.maxPerSeries) || (c.primaryGenre != null && picked.filter((p) => p.primaryGenre === c.primaryGenre).length >= caps.maxPerGenre);
}

function checkResult(r: RecommendResult, i: RecommendInput): void {
  const seed = seedOf(i);
  const filters = buildFilters(i, seed);
  const items = r.items.map((it) => byId.get(it.filmId)!);
  const k = i.request.k ?? 5;

  // 1. Nothing excluded (seen, hidden, disliked), nothing loved or liked, and never the seed itself.
  for (const it of r.items) {
    expect(i.profile.excludeIds.has(it.filmId)).toBe(false);
    expect(i.profile.likedIds.has(it.filmId)).toBe(false);
    expect(it.filmId).not.toBe(i.request.seed?.filmId);
  }
  // Documentaries only when the request asks for them or the seed is one.
  if (!i.request.includeDocumentaries && !seed?.documentary) for (const c of items) expect(c.documentary).toBe(false);
  // 2. Every filter holds.
  for (const c of items) {
    expect(passesFilters(c, filters)).toBe(true);
    if (filters.maxRuntimeMin != null) expect(c.runtimeMin!).toBeLessThanOrEqual(filters.maxRuntimeMin);
    if (requestCompany(i.request, i.profile.stated) === 'kids') expect(familyFilm(c)).toBe(true);
    const rule = minorRule(i.profile.viewer);
    if (rule.childAge != null) expect(childOk(c, rule.childAge)).toBe(true);
    if (rule.teenAge != null) expect(teenOk(c, rule.teenAge)).toBe(true);
    if (i.request.genres) expect(c.genres.some((g) => i.request.genres!.includes(g))).toBe(true);
  }
  // 3. Caps. They give way only for the films of one page, once no film that keeps them is left.
  const caps = requestCaps(i, DEFAULT_WEIGHTS);
  const eligible = fixtureCandidates.filter((c) => passesFilters(c, filters));
  // Under a kids rule a mood that fewer than five films fit takes those and films that fit its close moods first.
  const mood = i.request.moodId;
  const filled = mood != null && (filters.kids || filters.childAge != null) && eligible.filter((c) => fitsMood(c, mood)).length < KIDS_FILL_BELOW;
  const fillable = (c: Candidate) => !filled || [mood, ...CLOSE_MOODS[mood]].some((m) => fitsMood(c, m));
  if (!keepsCaps(items, caps)) {
    expect(items.length).toBeLessThanOrEqual(PAGE);
    for (const c of eligible) if (!items.includes(c) && fillable(c)) expect(blockedByCap(c, items, caps)).toBe(true);
  }
  // 5. Length, components and score ranges.
  expect(r.items.length).toBeLessThanOrEqual(Math.min(k, eligible.length));
  expect(r.items.length).toBeGreaterThanOrEqual(Math.min(k, PAGE, eligible.length));
  if (r.items.length < Math.min(k, eligible.length)) {
    for (const c of eligible) if (!items.includes(c) && fillable(c)) expect(blockedByCap(c, items, caps)).toBe(true);
  }
  expect(new Set(r.items.map((it) => it.filmId)).size).toBe(r.items.length);
  for (const it of r.items) {
    const { era = 0, kidsMood = 0, kidsFamily = 0, statedGenre = 0, statedEra = 0, company = 0, withKids = 0, ...base } = it.components;
    for (const v of Object.values(base)) expect(v >= 0 && v <= 1).toBe(true);
    if (!i.profile.viewer) expect(it.components).not.toHaveProperty('era');
    if (!i.profile.stated) for (const k of ['statedGenre', 'statedEra', 'company', 'withKids']) expect(it.components).not.toHaveProperty(k);
    expect(Math.abs(era)).toBeLessThanOrEqual(DEFAULT_WEIGHTS.ageEra);
    expect(Math.abs(kidsMood)).toBeLessThanOrEqual(DEFAULT_WEIGHTS.kidsMood / 2);
    expect([0, -DEFAULT_WEIGHTS.kidsFamily]).toContain(kidsFamily);
    expect(statedGenre >= 0 && statedGenre <= DEFAULT_WEIGHTS.aboutGenre).toBe(true);
    expect(statedEra >= 0 && statedEra <= DEFAULT_WEIGHTS.aboutEra).toBe(true);
    expect(Math.abs(company)).toBeLessThanOrEqual(DEFAULT_WEIGHTS.aboutCompany / 2);
    expect([0, DEFAULT_WEIGHTS.aboutKids / 2, DEFAULT_WEIGHTS.aboutKids]).toContain(withKids);
    const pre = it.score - era - kidsMood - kidsFamily - statedGenre - statedEra - company - withKids + (i.profile.notThisIds.has(it.filmId) ? DEFAULT_WEIGHTS.notThisPenalty : 0);
    expect(pre).toBeGreaterThanOrEqual(-1e-6);
    expect(pre).toBeLessThanOrEqual(1 + 1e-6);
  }
  // 6. Reasons name only liked films or the seed.
  for (const it of r.items) {
    for (const f of it.reasons) {
      if (f.kind === 'similar_to_liked') for (const id of f.filmIds) expect(i.profile.likedIds.has(id)).toBe(true);
      if (f.kind === 'similar_to_seed') expect(f.filmId).toBe(i.request.seed?.filmId);
    }
  }
}

describe('engine invariants (fixture catalog)', () => {
  it('1-3, 5, 6: no excluded film, filters and caps hold, ranges and reasons are valid', async () => {
    await fc.assert(
      fc.asyncProperty(arbInput, async (i) => {
        checkResult(await recommend(i, { source }), i);
      }),
      RUNS,
    );
  });

  it('4: the same input gives a deep-equal output, independent of the candidate order', async () => {
    await fc.assert(
      fc.property(arbInput, fc.shuffledSubarray(fixtureCandidates, { minLength: ids.length }), (i, shuffled) => {
        const a = rank(fixtureCandidates, i, DEFAULT_WEIGHTS, refsOf(i));
        expect(rank(shuffled, i, DEFAULT_WEIGHTS, refsOf(i))).toEqual(a);
        expect(rank([...fixtureCandidates].reverse(), i, DEFAULT_WEIGHTS, refsOf(i))).toEqual(a);
      }),
      RUNS,
    );
  });

  it('6: every item comes from the candidates', async () => {
    await fc.assert(
      fc.property(arbInput, fc.subarray(fixtureCandidates), (i, subset) => {
        const allowed = new Set(subset.map((c) => c.id));
        for (const it of rank(subset, i, DEFAULT_WEIGHTS, refsOf(i)).items) expect(allowed.has(it.filmId)).toBe(true);
      }),
      RUNS,
    );
  });

  it('7: the weights sum to 1 for every rating count and every mood or text combination', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000 }), fc.boolean(), fc.boolean(), fc.boolean(), (n, hasTaste, hasMood, lesserKnown) => {
        const w = effectiveWeights(DEFAULT_WEIGHTS, tasteAlpha(DEFAULT_WEIGHTS, n, hasTaste), hasMood, lesserKnown);
        expect(Math.abs(w.taste + w.mood + w.quality + w.popularity + w.novelty - 1)).toBeLessThanOrEqual(1e-9);
        for (const v of Object.values(w)) expect(v).toBeGreaterThanOrEqual(0);
        if (!hasMood) expect(w.mood).toBe(0);
      }),
      RUNS,
    );
  });

  it('9, 10: a bare mood request picks, and forces a taste pick, only from the films that fit it well', async () => {
    // A strong taste weight, so that only the well-fitting set keeps poor fits out.
    const W = { ...DEFAULT_WEIGHTS, moodTaste: 0.9 };
    await fc.assert(
      fc.property(arbMoodInput, (i) => {
        const k = i.request.k ?? 5;
        const fits = fitsWell(i, W);
        const picks = rank(fixtureCandidates, i, W, refsOf(i)).items.map((it) => byId.get(it.filmId)!);
        // 9. A pick the taste guarantee adds (absent without liked films) always fits well.
        const plain = new Set(rank(fixtureCandidates, i, W, { liked: [] }).items.map((it) => it.filmId));
        for (const c of picks) if (!plain.has(c.id)) expect(fits(c)).toBe(true);
        // 10. When the well-fitting films alone fill the list, every pick is one of them.
        const fitting = fixtureCandidates.filter(fits);
        const scales = { taste: i.profile.taste ? catalogScale(fixtureCandidates, i.profile.taste) : undefined };
        if (rank(fitting, i, W, { ...refsOf(i), scales }).items.length >= k) for (const c of picks) expect(fits(c)).toBe(true);
      }),
      RUNS,
    );
  });

  it('11: a pick says the era decided it only when the ranking without the era term leaves it out and its era term is positive', async () => {
    await fc.assert(
      fc.property(arbInput, (i) => {
        const r = rank(fixtureCandidates, i, DEFAULT_WEIGHTS, refsOf(i));
        const without = new Set(rank(fixtureCandidates, i, { ...DEFAULT_WEIGHTS, ageEra: 0 }, refsOf(i)).items.map((it) => it.filmId));
        for (const it of r.items) {
          const era = it.reasons.findIndex((f) => f.kind === 'era_fit');
          expect(era >= 0).toBe(!without.has(it.filmId) && (it.components.era ?? 0) > 0);
          if (era >= 0) expect(era).toBe(it.reasons.length - 1);
        }
      }),
      RUNS,
    );
  });

  it('12: a pick says a stated genre, era or kids decided it only when the ranking without that term leaves it out and its term is positive', async () => {
    await fc.assert(
      fc.property(arbInput, (i) => {
        const r = rank(fixtureCandidates, i, DEFAULT_WEIGHTS, refsOf(i));
        const without = (w: Partial<typeof DEFAULT_WEIGHTS>) => new Set(rank(fixtureCandidates, i, { ...DEFAULT_WEIGHTS, ...w }, refsOf(i)).items.map((it) => it.filmId));
        const [noGenre, noEra, noKids] = [without({ aboutGenre: 0 }), without({ aboutEra: 0 }), without({ aboutKids: 0 })];
        for (const it of r.items) {
          const film = byId.get(it.filmId)!;
          const genre = it.reasons.find((f) => f.kind === 'loved_genre');
          const era = it.reasons.find((f) => f.kind === 'liked_era');
          const kids = it.reasons.find((f) => f.kind === 'with_kids');
          expect(genre != null).toBe(!noGenre.has(it.filmId) && (it.components.statedGenre ?? 0) > 0);
          expect(era != null).toBe(!noEra.has(it.filmId) && (it.components.statedEra ?? 0) > 0);
          expect(kids != null).toBe(!noKids.has(it.filmId) && (it.components.withKids ?? 0) > 0);
          if (genre) expect(genre).toEqual({ kind: 'loved_genre', genre: i.profile.stated!.lovedGenres.find((g) => film.genres.includes(g)) });
          if (era) expect(era).toEqual({ kind: 'liked_era', era: eraOf(film.year) });
          const order = [genre, era, kids].filter((f) => f != null).map((f) => it.reasons.indexOf(f));
          expect(order).toEqual([...order].sort((a, b) => a - b));
        }
      }),
      RUNS,
    );
  });

  it('8: engine modules import only each other and node:crypto', () => {
    const dir = join(import.meta.dirname, '..');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const specs = [...readFileSync(join(dir, file), 'utf8').matchAll(/(?:^|\n)\s*(?:import|export)[^'"]*from\s+'([^']+)'/g)].map((m) => m[1]!);
      for (const s of specs) expect(s === 'node:crypto' || /^\.\/[\w-]+\.ts$/.test(s), `${file} imports ${s}`).toBe(true);
    }
  });
});

describe('engine scenarios', () => {
  it('caps animated films as one genre only while animation is their primary genre', () => {
    const animated = ['My Neighbor Totoro', "Kiki's Delivery Service", 'Coco'].map((t) => fixtureFilms.find((c) => c.id === byTitle(t))!);
    const scored = (primaryGenres: string[]) =>
      animated.map((c, i) => ({ candidate: { ...c, primaryGenre: primaryGenres[i]!, seriesQid: null, franchiseQid: null }, components: { taste: 0.5, mood: 0.5, quality: 0.5, popularity: 0.5, novelty: 0.5 }, baseScore: 0.5, fitScore: 0.5, score: 0.5 }));
    for (const c of animated) expect(c.genres).toContain('animation');
    expect(selectDiverse(scored(['animation', 'animation', 'animation']), 3, DEFAULT_WEIGHTS)).toHaveLength(2);
    expect(selectDiverse(scored(['fantasy', 'drama', 'family']), 3, DEFAULT_WEIGHTS)).toHaveLength(3);
  });

  it('breaks the genre cap rather than return fewer than 5', () => {
    const allDrama = fixtureCandidates.map((c) => ({ ...c, primaryGenre: 'drama' }));
    expect(rank(allDrama, input({ moodId: 'cozy' })).items).toHaveLength(5);
  });

  it("keeps a person's films only, without the genre cap", () => {
    const allDrama = fixtureCandidates.map((c) => ({ ...c, primaryGenre: 'drama', seriesQid: null, franchiseQid: null }));
    const only = allDrama.slice(0, 6).map((c) => c.id);
    const r = rank(allDrama, input({ onlyIds: only }));
    expect(r.items).toHaveLength(5);
    for (const item of r.items) expect(only).toContain(item.filmId);
    expect(rank(allDrama, input({ onlyIds: [] })).items).toEqual([]);
  });

  it('breaks the series cap last, rather than return fewer than 5', () => {
    const oneSeries = fixtureCandidates.map((c, n) => ({ ...c, seriesQid: 'Q1', primaryGenre: `g${n}` }));
    expect(rank(oneSeries, input({ moodId: 'epic' })).items).toHaveLength(5);
    const franchise = fixtureCandidates.map((c, n) => ({ ...c, seriesQid: null, franchiseQid: 'Q2', primaryGenre: `g${n}` }));
    expect(rank(franchise, input({ moodId: 'epic' })).items).toHaveLength(5);
    // Eight films of one series and one genre, and three of another genre: those three keep the series cap, so they are in.
    const others = fixtureCandidates.slice(0, 11).map((c, n) => ({ ...c, primaryGenre: n < 8 ? 'crime' : 'drama', seriesQid: n < 8 ? 'Q1' : null, franchiseQid: null }));
    const ids = rank(others, input({ onlyIds: undefined })).items.map((i) => i.filmId);
    expect(ids).toHaveLength(5);
    expect(ids).toEqual(expect.arrayContaining(others.slice(8).filter((c) => !c.documentary).map((c) => c.id)));
  });

  it('drops films longer than the seed minus 10 minutes with "shorter"', async () => {
    const seedId = byTitle('Lawrence of Arabia');
    const seed = byId.get(seedId)!;
    const r = await recommend(input({ seed: { filmId: seedId, modifiers: ['shorter'] }, k: 10 }), { source });
    expect(r.items.length).toBeGreaterThan(0);
    for (const it of r.items) expect(byId.get(it.filmId)!.runtimeMin!).toBeLessThanOrEqual(seed.runtimeMin! - 10);
    expect(r.items[0]!.reasons).toContainEqual({ kind: 'similar_to_seed', filmId: seedId });
  });

  it('keeps only films lighter than the seed with "lighter" and ranks them by similarity to it', async () => {
    const seedId = byTitle('Arrival');
    const seed = byId.get(seedId)!;
    const plain = await recommend(input({ seed: { filmId: seedId, modifiers: [] }, k: 10 }), { source });
    const r = await recommend(input({ seed: { filmId: seedId, modifiers: ['lighter'] }, k: 10 }), { source });
    expect(r.items.length).toBeGreaterThan(0);
    for (const it of r.items) expect(byId.get(it.filmId)!.mood!.axes.tone).toBeLessThan(seed.mood!.axes.tone);
    expect(plain.items.some((it) => byId.get(it.filmId)!.mood!.axes.tone >= seed.mood!.axes.tone)).toBe(true);
    expect(r.items[0]!.reasons).toContainEqual({ kind: 'similar_to_seed', filmId: seedId });
  });

  it('keeps only films darker than the seed with "darker"', async () => {
    const seedId = byTitle('Paddington 2');
    const seed = byId.get(seedId)!;
    const r = await recommend(input({ seed: { filmId: seedId, modifiers: ['darker'] }, k: 10 }), { source });
    expect(r.items.length).toBeGreaterThan(0);
    for (const it of r.items) expect(byId.get(it.filmId)!.mood!.axes.tone).toBeGreaterThan(seed.mood!.axes.tone);
  });

  it('names the liked film behind a taste pick and echoes versions and the input hash', async () => {
    const liked = byTitle('Arrival');
    const i = input({ k: 5 }, { taste: fixtureVector(liked), ratedCount: 30, likedIds: new Set([liked]) });
    const r = await recommend(i, { source });
    expect(r.items.length).toBe(5);
    expect(r.items.some((it) => it.reasons.some((f) => f.kind === 'similar_to_liked' && f.filmIds.includes(liked)))).toBe(true);
    expect(r).toMatchObject({ engineVersion: 'engine-5', catalogVersion: 'fixture-1', weights: DEFAULT_WEIGHTS });
    expect(r.inputHash).toMatch(/^[0-9a-f]{64}$/);
    expect((await recommend(i, { source })).inputHash).toBe(r.inputHash);
    expect((await recommend({ ...i, request: { ...i.request, k: 4 } }, { source })).inputHash).not.toBe(r.inputHash);
  });

  it('lets three liked films shift the picks of a mood request', async () => {
    const liked = ['Arrival', 'Memento', 'Primer'].map(byTitle);
    const taste = normalize(liked.map(fixtureVector).reduce((s, v) => s.map((x, n) => x + v[n]!), new Float32Array(fixtureVector(liked[0]!).length)));
    const cold = await recommend(input({ moodId: 'mind_bending' }), { source });
    const warm = await recommend(input({ moodId: 'mind_bending' }, { taste, ratedCount: 3, likedIds: new Set(liked) }), { source });
    expect(warm.items.map((it) => it.filmId)).not.toEqual(cold.items.map((it) => it.filmId));
    expect(warm.items.some((it) => it.reasons.some((f) => f.kind === 'similar_to_liked'))).toBe(true);
  });

  it('ranks free text that maps onto the axes by the axis match, not by title words', async () => {
    const target = { tone: 1, pace: 0, complexity: 1 };
    const speed = byTitle('Speed');
    const ask = (axisTarget?: typeof target) => recommend(input({ queryVector: fixtureVector(speed), axisTarget, k: 3 }), { source });
    const meanMatch = (r: RecommendResult) => r.items.reduce((s, it) => s + axisMatch(byId.get(it.filmId)!.mood!.axes, target), 0) / r.items.length;
    const textOnly = await ask();
    const r = await ask(target);
    expect(r.items.map((it) => it.filmId)).not.toContain(speed);
    expect(meanMatch(r)).toBeGreaterThan(meanMatch(textOnly));
    expect(r.items.some((it) => it.reasons.some((f) => f.kind === 'matches_request' && f.axes))).toBe(true);
  });

  it('never picks a loved film, even when it is the best match', async () => {
    const loved = byTitle('Arrival');
    const free = await recommend(input({ queryVector: fixtureVector(loved), k: 3 }), { source });
    expect(free.items[0]!.filmId).toBe(loved);
    const r = await recommend(input({ queryVector: fixtureVector(loved), k: 3 }, { taste: fixtureVector(loved), ratedCount: 1, likedIds: new Set([loved]) }), { source });
    expect(r.items.map((it) => it.filmId)).not.toContain(loved);
    expect(r.items.length).toBe(3);
  });

  it('leaves documentaries out unless the request asks for them', async () => {
    const doc = fixtureCandidates.find((c) => c.documentary)!;
    const ask = async (includeDocumentaries?: boolean) => (await recommend(input({ queryVector: doc.embedding, includeDocumentaries, k: 20 }), { source })).items.map((it) => it.filmId);
    expect(await ask()).not.toContain(doc.id);
    expect(await ask(true)).toContain(doc.id);
  });

  it('lets a teen see a rated film from its minimum age, and an unrated one only when it is mild and not horror', () => {
    const base = fixtureCandidates.find((c) => c.mood && !c.genres.includes('horror'))!;
    const rated = (minAge: number) => ({ ...base, minAge });
    const R = rated(17);
    expect(teenOk(R, 16)).toBe(false);
    expect(teenOk(R, 17)).toBe(true);
    expect(teenOk(rated(18), 17)).toBe(false);
    expect(teenOk(rated(13), 13)).toBe(true);
    const unrated = (intensity: number, genres: string[] = ['drama']) => ({ ...base, minAge: null, genres, mood: { ...base.mood!, axes: { ...base.mood!.axes, intensity } } });
    expect(teenOk(unrated(0.5), 13)).toBe(true);
    expect(teenOk(unrated(0.75), 17)).toBe(false);
    expect(teenOk(unrated(0, ['horror', 'drama']), 17)).toBe(false);
    expect(teenOk({ ...base, minAge: null, mood: null }, 17)).toBe(false);
  });

  it('hides a film from a teen below its tag age, whatever its rating and intensity', () => {
    const base = fixtureCandidates.find((c) => c.mood && !c.genres.includes('horror'))!;
    const aged = (ageMin: number | null, minAge: number | null = null) => ({ ...base, minAge, mood: { ...base.mood!, ageMin, axes: { ...base.mood!.axes, intensity: 0.25 } } });
    for (const age of [13, 17]) expect(teenOk(aged(18), age)).toBe(false);
    for (const minAge of [null, 0, 13]) {
      expect(teenOk(aged(16, minAge), 15)).toBe(false);
      expect(teenOk(aged(16, minAge), 16)).toBe(true);
      expect(teenOk(aged(null, minAge), 13)).toBe(true);
    }
    // A low tag age opens nothing: the rating still decides.
    expect(teenOk(aged(10, 17), 16)).toBe(false);
  });

  it('keeps every pick of a viewer under 13 to the kids rule, also on a solo mood, seed or genre request', async () => {
    const viewer = { birthYear: 2016, refYear: 2026 };
    const requests = [input({ moodId: 'adrenaline' }, { viewer }), input({ seed: { filmId: byTitle('Die Hard'), modifiers: [] } }, { viewer }), input({ genres: ['thriller', 'horror', 'comedy'] }, { viewer })];
    for (const i of requests) {
      const r = await recommend(i, { source });
      for (const it of r.items) expect(familyFilm(byId.get(it.filmId)!)).toBe(true);
    }
    expect((await recommend(input({ moodId: 'cozy' }, { viewer }), { source: fixtureSource() })).items.length).toBeGreaterThan(0);
  });

  it("adds the candidates of a child's own profile only when the kids lean applies", async () => {
    const asked: boolean[] = [];
    const counting: CandidateSource = { ...source, candidates: (q) => (asked.push(q.filters.kids), source.candidates(q)) };
    const kids = { stated: { watchWith: ['partner', 'kids'], lovedGenres: [], neverGenres: [], eras: [], intensity: null } satisfies StatedTaste };
    await recommend(input({ moodId: 'cozy', company: undefined }, kids), { source: counting });
    expect(asked).toEqual([false, true]);
    asked.length = 0;
    for (const i of [input({ moodId: 'cozy' }), input({ moodId: 'cozy', company: undefined, namesTopic: true }, kids), input({ moodId: 'cozy', company: 'couple' }, kids), input({ moodId: 'cozy', company: 'solo' }, kids)]) await recommend(i, { source: counting });
    expect(asked).toEqual([false, false, false, false]);
  });

  it('keeps the picks of an older viewer inside the set of films that fit a bare mood well', () => {
    for (const moodId of MOODS.map((m) => m.id)) {
      const plain = input({ moodId });
      const floor = fitFloor(plain);
      const fit = (id: string) => scoreCandidate(byId.get(id)!, scoringContext(plain, DEFAULT_WEIGHTS)).fitScore;
      const ids = (i: RecommendInput) => rank(fixtureCandidates, i).items.map((it) => it.filmId);
      if (!ids(plain).every((id) => fit(id) >= floor)) continue;
      for (const id of ids(input({ moodId }, { viewer: { birthYear: 1960, refYear: 2026 } }))) expect(fit(id)).toBeGreaterThanOrEqual(floor);
    }
  });

  it('brings in an era pick for some viewer and mood', () => {
    const eraPicks = [1960, 1990, 2008, 2016].flatMap((birthYear) =>
      MOODS.flatMap((m) => rank(fixtureCandidates, input({ moodId: m.id }, { viewer: { birthYear, refYear: 2026 } })).items.filter((it) => it.reasons.some((f) => f.kind === 'era_fit'))),
    );
    expect(eraPicks.length).toBeGreaterThan(0);
  });

  it('keeps kids requests to films made for children or families, all of them rather than others', async () => {
    const family = ['Paddington 2', 'My Neighbor Totoro', "Kiki's Delivery Service", 'Coco', 'The Straight Story'].map(byTitle).sort();
    expect(fixtureFilms.filter(familyFilm).map((c) => c.id).sort()).toEqual(family);
    for (const moodId of MOODS.map((m) => m.id)) {
      const r = await recommend(input({ moodId, company: 'kids' }), { source: fixtureSource() });
      expect(r.items.map((it) => it.filmId).sort()).toEqual(family);
    }
  });
});

describe('"About you" hard filters', () => {
  const NONE: StatedTaste = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
  const stated = (s: Partial<StatedTaste>) => ({ stated: { ...NONE, ...s } });
  const eligible = (i: RecommendInput) => {
    const filters = buildFilters(i, seedOf(i));
    return fixtureFilms.filter((c) => passesFilters(c, filters));
  };
  const has = (genre: string) => (c: Candidate) => c.genres.includes(genre);
  const all = 20;

  it('removes never genres from every pick unless the text names them', async () => {
    const without = await recommend(input({ moodId: 'scary', k: all }, stated({ neverGenres: ['horror'] })), { source });
    expect(without.items.length).toBeGreaterThan(0);
    for (const it of without.items) expect(byId.get(it.filmId)!.genres).not.toContain('horror');
    expect(eligible(input({ moodId: 'scary' }, stated({ neverGenres: ['horror'] }))).some(has('horror'))).toBe(false);
    expect(eligible(input({ moodId: 'scary', namedGenres: ['horror'] }, stated({ neverGenres: ['horror'] }))).some(has('horror'))).toBe(true);
  });

  it("keeps the seed's own genres", () => {
    const shining = byTitle('The Shining');
    expect(byId.get(shining)!.genres).toContain('horror');
    expect(eligible(input({ seed: { filmId: shining, modifiers: [] } }, stated({ neverGenres: ['horror'] }))).some(has('horror'))).toBe(true);
    expect(eligible(input({ seed: { filmId: byTitle('Die Hard'), modifiers: [] } }, stated({ neverGenres: ['horror'] }))).some(has('horror'))).toBe(false);
  });

  it('drops a film with an active never genre even when it has a genre the request names', () => {
    const horrorRequest = { queryVector: fixtureVector(byTitle('Hereditary')), genres: ['horror'], namedGenres: ['horror'] };
    const kept = eligible(input(horrorRequest, stated({ neverGenres: ['thriller'] }))).map((c) => c.id);
    expect(kept).toContain(byTitle('Hereditary'));
    expect(kept).not.toContain(byTitle('The Conjuring'));
    const both = eligible(input({ ...horrorRequest, namedGenres: ['horror', 'thriller'] }, stated({ neverGenres: ['thriller'] }))).map((c) => c.id);
    expect(both).toContain(byTitle('The Conjuring'));
  });

  it('holds the intensity ceiling on a bare mood only', () => {
    const gentle = stated({ intensity: 'gentle' });
    const picks = eligible(input({ moodId: 'adrenaline' }, gentle));
    expect(picks.length).toBeGreaterThan(0);
    for (const c of picks) expect(c.mood!.axes.intensity).toBeLessThanOrEqual(0.25);
    expect(buildFilters(input({ moodId: 'adrenaline' }, gentle)).ceiling).toBe('gentle');
    expect(buildFilters(input({ moodId: 'adrenaline' }, stated({ intensity: 'anything' }))).ceiling).toBeNull();
    expect(buildFilters(input({ seed: { filmId: byTitle('Die Hard'), modifiers: [] } }, gentle)).ceiling).toBeNull();
    expect(buildFilters(input({ moodId: 'adrenaline', queryVector: fixtureVector(byTitle('Die Hard')), namesTopic: true }, gentle)).ceiling).toBeNull();
  });

  it('turns on the kids rule for Kids alone when the request names no company, and keeps it for a viewer under 13 whatever the answers', async () => {
    expect(buildFilters(input({ moodId: 'cozy' }, stated({ watchWith: ['kids'] }))).kids).toBe(false);
    expect(buildFilters(input({ moodId: 'cozy', company: undefined }, stated({ watchWith: ['kids'] }))).kids).toBe(true);
    expect(buildFilters(input({ moodId: 'cozy', company: undefined }, stated({ watchWith: ['alone', 'kids'] }))).kids).toBe(false);
    const child = { viewer: { birthYear: 2016, refYear: 2026 }, ...stated({ watchWith: ['friends'], lovedGenres: ['action', 'science_fiction'], neverGenres: ['romance'], intensity: 'anything' }) };
    for (const i of [input({ moodId: 'adrenaline' }, child), input({ seed: { filmId: byTitle('Die Hard'), modifiers: [] } }, child), input({ genres: ['thriller', 'action'] }, child)]) {
      for (const it of (await recommend(i, { source })).items) expect(familyFilm(byId.get(it.filmId)!)).toBe(true);
    }
  });

  it('sets none of its filters without answers', () => {
    expect(buildFilters(input({ moodId: 'scary' }))).toMatchObject({ neverGenres: null, ceiling: null });
  });
});
