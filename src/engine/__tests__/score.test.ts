import { describe, expect, it } from 'vitest';
import { ageFloor, eraAffinity, familyLeaning, kidsMoodPrior } from '../age.ts';
import { buildFilters, familyFilm, passesFilters } from '../filters.ts';
import { keepTastePick, MOOD_FIT_POOL, moodFitSets, TASTE_PICK_MIN_LIKED, wellFitting } from '../mmr.ts';
import { MOODS, normaliseAxis } from '../moods.ts';
import { rank, seedNeighbourhoods } from '../recommend.ts';
import { closestLiked } from '../reasons.ts';
import { axisMatch, moodTarget, requestTarget, scoreCandidate, type Scored, scoringContext, TOPIC_SHARE } from '../score.ts';
import { catalogScale, relativeSimilarity, scaleFrom } from '../scale.ts';
import { dot as cosine } from '../vector.ts';
import type { Candidate, StatedTaste } from '../types.ts';
import { DEFAULT_WEIGHTS, effectiveWeights, requestFocus, tasteAlpha } from '../weights.ts';
import { byTitle, fixtureCandidates, fixtureTags, fixtureVector, input } from './fixture-source.ts';

const sum = (w: object) => (Object.values(w) as number[]).reduce((s, v) => s + v, 0);

describe('weights', () => {
  it('scales taste with the cold start and rescales the rest to sum 1', () => {
    const at = (n: number) => effectiveWeights(DEFAULT_WEIGHTS, tasteAlpha(DEFAULT_WEIGHTS, n, true), true);
    expect(at(0).taste).toBe(0);
    expect(at(0).mood).toBeCloseTo(0.35 / 0.65, 9);
    expect(at(0).quality).toBeCloseTo(0.15 / 0.65, 9);
    expect(at(0).popularity).toBeCloseTo(0.1 / 0.65, 9);
    expect(at(0).novelty).toBeCloseTo(0.05 / 0.65, 9);
    // 60% of the taste weight at three ratings: taste matters from the first few likes on. With a
    // mood it orders the films that fit (`moodTaste`); with nothing else asked it leads (`taste`).
    expect(at(3).taste).toBeCloseTo(0.1 * 0.6, 9);
    expect(at(2).taste).toBeCloseTo(0.1 * 0.5, 9);
    expect(at(3).mood / at(3).quality).toBeCloseTo(0.35 / 0.15, 9);
    expect(at(30).taste).toBeCloseTo(0.1 * 30 / 32, 9);
    expect(effectiveWeights(DEFAULT_WEIGHTS, tasteAlpha(DEFAULT_WEIGHTS, 3, true), false).taste).toBeCloseTo(0.35 * 0.6, 9);
    expect(at(60).taste).toBeGreaterThan(at(30).taste);
    for (const n of [0, 2, 3, 30, 60]) expect(sum(at(n))).toBeCloseTo(1, 9);
  });

  it('reads a cosine against its reference scale: 0 at the catalog median, 1 at the best match', () => {
    const s = scaleFrom(Array.from({ length: 1001 }, (_, i) => i / 1000));
    expect(s).toEqual({ p50: 0.5, p90: expect.closeTo(0.9, 9), p99: expect.closeTo(0.99, 9), p995: expect.closeTo(0.995, 9), p999: expect.closeTo(0.999, 9), max: 1 });
    expect(relativeSimilarity(0.5, s)).toBe(0);
    expect(relativeSimilarity(0.2, s)).toBe(0);
    expect(relativeSimilarity(1, s)).toBe(1);
    expect(relativeSimilarity(0.75, s)).toBeCloseTo(0.5, 9);
  });

  it('drops the mood weight with no mood and no text', () => {
    const w = effectiveWeights(DEFAULT_WEIGHTS, 0, false);
    expect(w).toEqual({ taste: 0, mood: 0, quality: expect.closeTo(0.5, 9), popularity: expect.closeTo(1 / 3, 9), novelty: expect.closeTo(1 / 6, 9) });
    const full = effectiveWeights(DEFAULT_WEIGHTS, 1, false);
    expect(full.taste).toBeCloseTo(0.35, 9);
    expect(full.quality).toBeCloseTo(0.325, 9);
    expect(sum(full)).toBeCloseTo(1, 9);
  });

  it('favours well-known films by default and swaps that for a lesser-known request', () => {
    const plain = effectiveWeights(DEFAULT_WEIGHTS, 0, true);
    const lesser = effectiveWeights(DEFAULT_WEIGHTS, 0, true, true);
    expect(plain.popularity).toBeGreaterThan(plain.novelty);
    expect(lesser.popularity).toBeCloseTo(plain.novelty, 9);
    expect(lesser.novelty).toBeCloseTo(plain.popularity, 9);
    const known = film({ popPct: 0.9, qualityPct: 0.7 });
    const obscure = film({ popPct: 0.1, qualityPct: 0.7 });
    const score = (c: Candidate, lesserKnown?: boolean) => scoreCandidate(c, scoringContext(input({ moodId: 'cozy', lesserKnown }), DEFAULT_WEIGHTS)).score;
    expect(score(known)).toBeGreaterThan(score(obscure));
    expect(score(obscure, true)).toBeGreaterThan(score(known, true));
  });

  it('gives taste no weight without a taste vector, whatever the rating count', () => {
    expect(tasteAlpha(DEFAULT_WEIGHTS, 50, false)).toBe(0);
    expect(scoringContext(input({ moodId: 'cozy' }, { ratedCount: 50 }), DEFAULT_WEIGHTS).weights.taste).toBe(0);
  });
});

const film = (over: Partial<Candidate>): Candidate => ({ ...fixtureCandidates[0]!, ...over });

describe('filters', () => {
  it('counts a film as made for children or families only with a family genre, a G rating or animation rated PG, a mild mood row and no rating above PG', () => {
    /** A film with genre buckets, a minimum age and tone and intensity levels of 1-5, or no mood row. */
    const at = (genres: string[], minAge: number | null, tone: number, intensity: number) =>
      film({ genres, minAge, mood: { axes: { tone: normaliseAxis(tone), pace: 0.5, intensity: normaliseAxis(intensity), complexity: 0.5 }, fits: {}, familyOk: true, family: null, ageMin: null, known: null } });
    expect(familyFilm(at(['family', 'comedy'], 8, 3, 2))).toBe(true);
    expect(familyFilm(at(['animation'], 13, 2, 2))).toBe(false);
    // Animation is a format: unrated or rated R it admits nothing on its own; rated PG, or with a family bucket, it does.
    expect(familyFilm(at(['animation', 'fantasy'], null, 2, 2))).toBe(false);
    expect(familyFilm(at(['animation', 'fantasy'], 17, 2, 2))).toBe(false);
    expect(familyFilm(at(['animation', 'fantasy'], 8, 2, 2))).toBe(true);
    expect(familyFilm(at(['animation', 'family'], null, 2, 2))).toBe(true);
    expect(familyFilm(at(['comedy'], 0, 2, 2))).toBe(true);
    expect(familyFilm(at(['drama'], 0, 3, 3))).toBe(true);
    expect(familyFilm(at(['family', 'horror'], 8, 2, 2))).toBe(false);
    expect(familyFilm(at(['animation', 'war'], null, 2, 2))).toBe(false);
    expect(familyFilm(at(['family'], null, 4, 2))).toBe(false);
    expect(familyFilm(at(['family'], null, 3, 4))).toBe(false);
    expect(familyFilm(at(['family'], null, 3, 3))).toBe(true);
    expect(familyFilm(at(['comedy', 'adventure'], 8, 1, 1))).toBe(false);
    expect(familyFilm({ ...at(['family'], 8, 2, 2), mood: null })).toBe(false);
  });

  it('applies runtime, exclusions and the mood-row requirement', () => {
    const f = buildFilters(input({ maxRuntimeMin: 100, moodId: 'cozy' }, { excludeIds: new Set(['Q1']) }));
    expect(passesFilters(film({ id: 'Q2', runtimeMin: 100 }), f)).toBe(true);
    expect(passesFilters(film({ id: 'Q2', runtimeMin: 101 }), f)).toBe(false);
    expect(passesFilters(film({ id: 'Q2', runtimeMin: null }), f)).toBe(false);
    expect(passesFilters(film({ id: 'Q1', runtimeMin: 90 }), f)).toBe(false);
    expect(passesFilters(film({ id: 'Q2', runtimeMin: 90, mood: null }), f)).toBe(false);
    expect(passesFilters(film({ id: 'Q2', runtimeMin: 90, mood: null }), buildFilters(input({ maxRuntimeMin: 100 })))).toBe(true);
  });

  it('caps the runtime at the seed minus 10 minutes with "shorter" and excludes the seed', () => {
    const seed = film({ id: 'Q9', runtimeMin: 120 });
    const f = buildFilters(input({ maxRuntimeMin: 150, seed: { filmId: 'Q9', modifiers: ['shorter'] } }), seed);
    expect(f.maxRuntimeMin).toBe(110);
    expect(f.excludeIds.has('Q9')).toBe(true);
    expect(buildFilters(input({ maxRuntimeMin: 90, seed: { filmId: 'Q9', modifiers: ['shorter'] } }), seed).maxRuntimeMin).toBe(90);
  });

  it('keeps only films released after the seed with "newer"', () => {
    const seed = film({ id: 'Q9', year: 2010 });
    const f = buildFilters(input({ seed: { filmId: 'Q9', modifiers: ['newer'] } }), seed);
    expect(f.afterYear).toBe(2010);
    expect(passesFilters(film({ id: 'Q2', year: 2011 }), f)).toBe(true);
    expect(passesFilters(film({ id: 'Q2', year: 2010 }), f)).toBe(false);
    expect(passesFilters(film({ id: 'Q2', year: null }), f)).toBe(false);
    expect(buildFilters(input({ seed: { filmId: 'Q9', modifiers: [] } }), seed).afterYear).toBeNull();
  });

  it('bounds the tone with "lighter" and "darker" and the pace with "faster", relative to the seed', () => {
    const mood = fixtureCandidates[0]!.mood!;
    const at = (tone: number, pace: number) => ({ ...mood, axes: { ...mood.axes, tone, pace } });
    const seed = film({ id: 'Q9', mood: at(0.5, 0.5) });
    const lighter = buildFilters(input({ seed: { filmId: 'Q9', modifiers: ['lighter'] } }), seed);
    expect(passesFilters(film({ id: 'Q2', mood: at(0.25, 0.5) }), lighter)).toBe(true);
    expect(passesFilters(film({ id: 'Q2', mood: at(0.5, 0.5) }), lighter)).toBe(false);
    expect(passesFilters(film({ id: 'Q2', mood: at(0.75, 0.5) }), lighter)).toBe(false);
    const darker = buildFilters(input({ seed: { filmId: 'Q9', modifiers: ['darker'] } }), seed);
    expect(passesFilters(film({ id: 'Q2', mood: at(0.75, 0.5) }), darker)).toBe(true);
    expect(passesFilters(film({ id: 'Q2', mood: at(0.5, 0.5) }), darker)).toBe(false);
    const faster = buildFilters(input({ seed: { filmId: 'Q9', modifiers: ['faster'] } }), seed);
    expect(passesFilters(film({ id: 'Q2', mood: at(0.5, 0.75) }), faster)).toBe(true);
    expect(passesFilters(film({ id: 'Q2', mood: at(0.5, 0.5) }), faster)).toBe(false);
    const none = buildFilters(input({ seed: { filmId: 'Q9', modifiers: [] } }), seed);
    expect(none).toMatchObject({ axisMin: {}, axisMax: {} });
    expect(buildFilters(input({ seed: { filmId: 'Q9', modifiers: ['lighter'] } }), film({ id: 'Q9', mood: null }))).toMatchObject({ axisMax: {} });
  });

  it('keeps the axis bounds of the text, and the tighter bound where a seed bounds the same axis', () => {
    const mood = fixtureCandidates[0]!.mood!;
    const at = (tone: number, pace: number) => ({ ...mood, axes: { ...mood.axes, tone, pace } });
    const slow = buildFilters(input({ axisBounds: { pace: { max: 0.5 } } }));
    expect(passesFilters(film({ id: 'Q2', mood: at(0.5, 0.5) }), slow)).toBe(true);
    expect(passesFilters(film({ id: 'Q2', mood: at(0.5, 0.75) }), slow)).toBe(false);
    expect(passesFilters(film({ id: 'Q2', mood: null }), slow)).toBe(false);
    expect(buildFilters(input({ axisBounds: { pace: { min: 0.5 } } })).axisMin).toEqual({ pace: 0.5 });
    const seed = film({ id: 'Q9', mood: at(0.75, 0.5) });
    expect(buildFilters(input({ axisBounds: { tone: { max: 0.5 } }, seed: { filmId: 'Q9', modifiers: ['lighter'] } }), seed).axisMax).toEqual({ tone: 0.5 });
    expect(buildFilters(input({ axisBounds: { tone: { max: 0.75 } }, seed: { filmId: 'Q9', modifiers: ['lighter'] } }), seed).axisMax).toEqual({ tone: 0.625 });
  });

  it('keeps only films of a named decade, also with "newer" on a seed', () => {
    const f = buildFilters(input({ years: { from: 1970, to: 1979 } }));
    expect(f).toMatchObject({ afterYear: 1969, beforeYear: 1980 });
    for (const [year, ok] of [[1970, true], [1979, true], [1969, false], [1980, false], [null, false]] as const) expect(passesFilters(film({ id: 'Q2', year }), f), String(year)).toBe(ok);
    const seed = film({ id: 'Q9', year: 1974 });
    expect(buildFilters(input({ years: { from: 1970, to: 1979 }, seed: { filmId: 'Q9', modifiers: ['newer'] } }), seed)).toMatchObject({ afterYear: 1974, beforeYear: 1980 });
    expect(buildFilters(input({})).beforeYear).toBeNull();
  });

  it('leaves out the genres the text rules out, whatever the never list lifts', () => {
    const f = buildFilters(input({ withoutGenres: ['horror'], genres: ['horror'], namedGenres: ['horror'] }));
    expect(f.neverGenres).toEqual(new Set(['horror']));
    expect(passesFilters(film({ id: 'Q2', genres: ['horror', 'thriller'] }), f)).toBe(false);
    expect(passesFilters(film({ id: 'Q2', genres: ['thriller'] }), buildFilters(input({ withoutGenres: ['horror'] })))).toBe(true);
    expect(buildFilters(input({})).neverGenres).toBeNull();
  });
});

describe('taste pick', () => {
  const unit = (i: number) => {
    const v = new Float32Array(fixtureCandidates[0]!.embedding.length);
    v[i] = 1;
    return v;
  };
  const scored = (id: number, axis: number, score: number, genre = `g${id}`): Scored => ({
    candidate: film({ id: `Q${id}`, embedding: unit(axis), primaryGenre: genre, seriesQid: null, franchiseQid: null, year: null }),
    components: { taste: 0.5, mood: 0.5, quality: 0.5, popularity: 0.5, novelty: 0.5 },
    baseScore: score,
    fitScore: score,
    score,
  });
  const liked = [0, 1, 2].map((i) => film({ id: `Q10${i}`, embedding: unit(i) }));
  const picks = [1, 2, 3, 4, 5].map((id) => scored(id, 10 + id, 0.9 - id / 100));
  const close = scored(6, 0, 0.5);
  const ids = (xs: readonly Scored[]) => xs.map((s) => s.candidate.id);
  const near = (c: Candidate, l: Candidate) => cosine(c.embedding, l.embedding) >= 0.62;

  it('swaps the last pick for the best film close to a liked one when no pick is', () => {
    expect(ids(keepTastePick(picks, [...picks, close], liked, DEFAULT_WEIGHTS, near))).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q6']);
  });

  it('leaves the picks alone with too few liked films, a taste pick already in, or no film that keeps the caps', () => {
    expect(TASTE_PICK_MIN_LIKED).toBe(3);
    expect(ids(keepTastePick(picks, [...picks, close], liked.slice(0, 2), DEFAULT_WEIGHTS, near))).toEqual(ids(picks));
    const withTaste = [...picks.slice(0, 4), scored(7, 1, 0.8)];
    expect(ids(keepTastePick(withTaste, [...withTaste, close], liked, DEFAULT_WEIGHTS, near))).toEqual(ids(withTaste));
    const sameGenre = picks.map((p, i) => (i < 2 ? scored(i + 1, 11 + i, p.score, 'drama') : p));
    const capped = scored(6, 0, 0.5, 'drama');
    expect(ids(keepTastePick(sameGenre, [...sameGenre, capped], liked, DEFAULT_WEIGHTS, near))).toEqual(ids(sameGenre));
  });

  it('forces no taste pick when the only film close to a liked one fits the request poorly', () => {
    const withMood = (s: Scored, fit: number): Scored => ({ ...s, fitScore: fit });
    const fitting = Array.from({ length: MOOD_FIT_POOL }, (_, i) => withMood(scored(20 + i, 20 + i, 0.6), 0.9));
    const poor = withMood(close, 0.4);
    const pool = wellFitting([...fitting, poor]);
    expect(pool).toHaveLength(MOOD_FIT_POOL);
    expect(ids(pool)).not.toContain(poor.candidate.id);
    expect(ids(keepTastePick(picks, pool, liked, DEFAULT_WEIGHTS, near))).toEqual(ids(picks));
    expect(ids(wellFitting([withMood(close, 0.9), ...fitting]))).toContain(close.candidate.id);
  });

  it('adds as many of the best-fitting family films to each well-fitting set when it is given the family test', () => {
    const fits = Array.from({ length: 4 * MOOD_FIT_POOL }, (_, i) => ({ ...scored(30 + i, 30 + i, 0.5), fitScore: 1 - i / 1000 }));
    const family = (c: Candidate) => Number(c.id.slice(1)) % 4 === 0;
    const [narrow, wide, all] = moodFitSets(fits, family) as [Scored[], Scored[], Scored[]];
    const best = (xs: readonly Scored[], n: number) => ids(xs.slice(0, n));
    expect(ids(narrow)).toEqual(ids(fits).filter((id) => best(fits, MOOD_FIT_POOL).includes(id) || best(fits.filter((s) => family(s.candidate)), MOOD_FIT_POOL).includes(id)));
    expect(narrow.length).toBeGreaterThan(MOOD_FIT_POOL);
    expect(wide.length).toBeGreaterThan(narrow.length);
    expect(all).toHaveLength(fits.length);
    expect(moodFitSets(fits)).toEqual([wellFitting(fits), wellFitting(fits, 3 * MOOD_FIT_POOL), fits]);
  });
});

describe('scoring', () => {
  it('keeps every component in [0, 1] and uses 0.5 taste without a profile', () => {
    const ctx = scoringContext(input({ moodId: 'scary' }), DEFAULT_WEIGHTS);
    for (const c of fixtureCandidates) {
      const s = scoreCandidate(c, ctx);
      expect(s.components.taste).toBe(0.5);
      for (const v of [...Object.values(s.components), s.baseScore]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('ranks scary films first for the scary mood', () => {
    const r = rank(fixtureCandidates, input({ moodId: 'scary', k: 3 }));
    const genres = r.items.map((i) => fixtureCandidates.find((c) => c.id === i.filmId)!.primaryGenre);
    expect(genres.filter((g) => g === 'horror' || g === 'thriller').length).toBeGreaterThanOrEqual(2);
  });

  it('subtracts 0.2 for a film marked "not this"', () => {
    const id = byTitle('The Shining');
    const plain = scoreCandidate(fixtureCandidates.find((c) => c.id === id)!, scoringContext(input({ moodId: 'scary' }), DEFAULT_WEIGHTS));
    const marked = scoreCandidate(
      fixtureCandidates.find((c) => c.id === id)!,
      scoringContext(input({ moodId: 'scary' }, { notThisIds: new Set([id]) }), DEFAULT_WEIGHTS),
    );
    expect(marked.baseScore).toBe(plain.baseScore);
    expect(marked.score).toBeCloseTo(plain.score - 0.2, 6);
  });

  it('scores the mood as half axis match, half mood fit', () => {
    const c = fixtureCandidates.find((x) => x.id === byTitle('My Neighbor Totoro'))!;
    const s = scoreCandidate(c, scoringContext(input({ moodId: 'cozy' }), DEFAULT_WEIGHTS));
    const t = moodTarget('cozy');
    const match = 1 - (Math.abs(c.mood!.axes.tone - t.tone) + Math.abs(c.mood!.axes.pace - t.pace) + Math.abs(c.mood!.axes.intensity - t.intensity) + Math.abs(c.mood!.axes.complexity - t.complexity)) / 4;
    expect(s.components.mood).toBeCloseTo(0.5 * match + 0.5 * c.mood!.fits.cozy!, 6);
  });

  it('scores a "like X" request mostly by similarity to the seed, a fifth by axis match', () => {
    const seed = fixtureCandidates.find((x) => x.id === byTitle('Arrival'))!;
    const c = fixtureCandidates.find((x) => x.id === byTitle('Memento'))!;
    const req = input({ seed: { filmId: seed.id, modifiers: [] } });
    const scale = catalogScale(fixtureCandidates, seed.embedding, true);
    const s = scoreCandidate(c, scoringContext(req, DEFAULT_WEIGHTS, seed, { seed: scale }));
    const match = axisMatch(c.mood!.axes, requestTarget(req, seed)!);
    expect(s.components.mood).toBeCloseTo(0.2 * match + 0.8 * relativeSimilarity(cosine(c.embedding, seed.embedding), scale), 6);
  });

  it('gives every film a mood fit for every mood, so near misses still rank', () => {
    const outside = fixtureCandidates.find((c) => !fixtureTags.find((t) => t.film_id === c.id)!.moods.some((m) => m.id === 'cozy'))!;
    expect(outside.mood!.fits.cozy).toBeGreaterThan(0);
    const s = scoreCandidate(outside, scoringContext(input({ moodId: 'cozy' }), DEFAULT_WEIGHTS));
    expect(s.components.mood).toBeGreaterThan(0.6 * (1 - 1) + 0.4 * 0);
    for (const c of fixtureCandidates) expect(Object.keys(c.mood!.fits)).toHaveLength(12);
  });

  it('compares only the axes a target names', () => {
    const c = fixtureCandidates[0]!;
    const full = axisMatch(c.mood!.axes, { tone: 0, pace: 0, intensity: 0, complexity: 0 });
    expect(full).toBeCloseTo(1 - (c.mood!.axes.tone + c.mood!.axes.pace + c.mood!.axes.intensity + c.mood!.axes.complexity) / 4, 9);
    expect(axisMatch(c.mood!.axes, { tone: c.mood!.axes.tone })).toBe(1);
    expect(axisMatch(c.mood!.axes, {})).toBe(0);
  });

  it('keeps only films of a named genre and scores the text similarity as a topical term', () => {
    const v = fixtureVector(byTitle('Arrival'));
    const req = input({ queryVector: v, genres: ['science_fiction'], moodId: 'mind_bending' });
    const f = buildFilters(req);
    for (const c of fixtureCandidates) expect(passesFilters(c, f)).toBe(c.genres.includes('science_fiction'));
    const c = fixtureCandidates.find((x) => x.id === byTitle('Memento'))!;
    const scales = { query: catalogScale(fixtureCandidates, v) };
    const text = relativeSimilarity(cosine(c.embedding, v), scales.query);
    const moodOnly = scoreCandidate(c, scoringContext(input({ moodId: 'mind_bending' }), DEFAULT_WEIGHTS)).components.mood;
    const topical = scoreCandidate(c, scoringContext(req, DEFAULT_WEIGHTS, null, scales)).components.mood;
    expect(topical).toBeCloseTo((1 - TOPIC_SHARE) * moodOnly + TOPIC_SHARE * text, 6);
    // With no mood and no axes, the topical term is the whole mood component.
    expect(scoreCandidate(c, scoringContext(input({ queryVector: v, genres: ['thriller'] }), DEFAULT_WEIGHTS, null, scales)).components.mood).toBeCloseTo(text, 6);
  });

  it('scores free text by cosine and taste by cosine to the profile', () => {
    const v = fixtureVector(byTitle('Arrival'));
    const c = fixtureCandidates.find((x) => x.id === byTitle('Arrival'))!;
    const s = scoreCandidate(c, scoringContext(input({ queryVector: v }, { taste: v, ratedCount: 10 }), DEFAULT_WEIGHTS));
    expect(s.components.mood).toBeCloseTo(1, 5);
    expect(s.components.taste).toBeCloseTo(1, 5);
  });
});

describe('request first', () => {
  const shining = byTitle('The Shining');
  const sweet = ['Paddington 2', 'My Neighbor Totoro', 'Amélie'].map(byTitle).filter(Boolean);
  const taste = (() => {
    const v = new Float32Array(fixtureVector(shining).length);
    for (const id of sweet) fixtureVector(id).forEach((x, i) => (v[i]! += x));
    return v;
  })();
  const profile = { taste, ratedCount: 30, likedIds: new Set(sweet) };

  it('lets content lead and taste only break ties when the text names a topic or the request has a seed', () => {
    expect(requestFocus({ company: 'solo', queryVector: taste, genres: ['horror'] })).toBe('content');
    expect(requestFocus({ company: 'solo', seed: { filmId: shining, modifiers: [] } })).toBe('content');
    expect(requestFocus({ company: 'solo', queryVector: taste })).toBe('content');
    expect(requestFocus({ company: 'solo', queryVector: taste, moodId: 'cozy' })).toBe('mood');
    expect(requestFocus({ company: 'solo', queryVector: taste, axisTarget: { tone: 1 } })).toBe('mood');
    expect(requestFocus({ company: 'solo', moodId: 'cozy' })).toBe('mood');
    const w = scoringContext(input({ queryVector: fixtureVector(shining), genres: ['horror'] }, profile), DEFAULT_WEIGHTS).weights;
    expect(w.mood).toBeGreaterThan(10 * w.taste);
    expect(sum(w)).toBeCloseTo(1, 9);
  });

  it('keeps the picks of a topic request when a profile pulls elsewhere', () => {
    const ask = (p = {}) => rank(fixtureCandidates, input({ queryVector: fixtureVector(shining), genres: ['horror', 'thriller'], k: 3 }, p)).items.map((i) => i.filmId);
    expect(ask(profile)).toEqual(ask());
  });

  it('keeps a seed request inside the seed neighbourhood and widens it only when too few films are left', () => {
    const seed = fixtureCandidates.find((c) => c.id === shining)!;
    const others = fixtureCandidates.filter((c) => c.id !== shining);
    const scale = catalogScale(fixtureCandidates, seed.embedding, true);
    const [p99, p90, all] = seedNeighbourhoods(others, seed, scale);
    for (const c of p99!) expect(cosine(c.embedding, seed.embedding)).toBeGreaterThanOrEqual(scale.p99);
    for (const c of p90!) expect(cosine(c.embedding, seed.embedding)).toBeGreaterThanOrEqual(scale.p90);
    expect(p99!.length).toBeLessThanOrEqual(p90!.length);
    expect(all).toHaveLength(others.length);
    const picks = rank(fixtureCandidates, input({ seed: { filmId: shining, modifiers: [] }, k: 3 }), DEFAULT_WEIGHTS, { seed }).items;
    expect(picks).toHaveLength(3);
    for (const it of picks) expect(cosine(fixtureCandidates.find((c) => c.id === it.filmId)!.embedding, seed.embedding)).toBeGreaterThanOrEqual(scale.p90);
  });
});

describe('reasons', () => {
  const liked = ['Arrival', 'Primer', 'Paddington 2'].map(byTitle);
  const films = liked.map((id) => fixtureCandidates.find((c) => c.id === id)!);
  const scales = { liked: new Map(films.map((f) => [f.id, catalogScale(fixtureCandidates, f.embedding, true)])) };

  it('names at most one liked film, and only a pick among its closest films', () => {
    for (const c of fixtureCandidates) {
      const id = closestLiked(c, films, scales);
      if (id == null) continue;
      expect(liked).toContain(id);
      expect(cosine(c.embedding, films.find((f) => f.id === id)!.embedding)).toBeGreaterThanOrEqual(scales.liked.get(id)!.p995);
    }
    const far = fixtureCandidates.filter((c) => !liked.includes(c.id)).sort((a, b) => cosine(a.embedding, films[0]!.embedding) - cosine(b.embedding, films[0]!.embedding))[0]!;
    expect(closestLiked(far, films.slice(0, 1), scales)).toBeNull();
  });

  it('claims "close to what you described" only for picks near the text', () => {
    const v = fixtureVector(byTitle('Arrival'));
    const r = rank(fixtureCandidates, input({ queryVector: v, k: 10 }));
    const query = catalogScale(fixtureCandidates, v);
    for (const it of r.items) {
      const c = fixtureCandidates.find((x) => x.id === it.filmId)!;
      expect(it.reasons.some((f) => f.kind === 'matches_request')).toBe(cosine(c.embedding, v) >= query.p99);
    }
  });
});

describe('age priors', () => {
  const W = DEFAULT_WEIGHTS;
  const viewer = (birthYear: number) => ({ birthYear, refYear: 2026 });
  const era = (c: Candidate, birthYear: number) => W.ageEra * eraAffinity(c.year, birthYear, ageFloor(birthYear, 2026));
  const kids = (c: Candidate) => W.kidsMood * kidsMoodPrior(c.mood!.axes);
  const family = (c: Candidate) => (familyLeaning(c) ? 0 : -W.kidsFamily);
  /** Scores every fixture film for a request with and without a viewer born in `birthYear`. */
  const both = (request: Parameters<typeof input>[0], birthYear: number, seed: Candidate | null = null) =>
    fixtureCandidates.map((c) => ({
      c,
      plain: scoreCandidate(c, scoringContext(input(request), W, seed)),
      aged: scoreCandidate(c, scoringContext(input(request, { viewer: viewer(birthYear) }), W, seed)),
    }));

  it('adds only the era term to the score of a bare mood; the fit score stays, so the well-fitting set does too', () => {
    for (const { c, plain, aged } of both({ moodId: 'cozy' }, 1960)) {
      expect(aged.fitScore).toBe(plain.fitScore);
      expect(aged.baseScore).toBe(plain.baseScore);
      expect(aged.score).toBeCloseTo(plain.score + era(c, 1960), 5);
      expect(aged.components.era).toBeCloseTo(era(c, 1960), 5);
      expect(aged.components).not.toHaveProperty('kidsMood');
      expect(aged.components).not.toHaveProperty('kidsFamily');
    }
    expect(both({ moodId: 'cozy' }, 1960).some(({ plain, aged }) => aged.score !== plain.score)).toBe(true);
  });

  it('leaves seed, genre, plain-text and topic requests as they were, also for a child', () => {
    const seed = fixtureCandidates.find((c) => c.id === byTitle('Arrival'))!;
    const requests: Array<[Parameters<typeof input>[0], Candidate | null]> = [
      [{ seed: { filmId: seed.id, modifiers: [] } }, seed],
      [{ genres: ['comedy'], queryVector: fixtureVector(byTitle('Chef')) }, null],
      [{ queryVector: fixtureVector(byTitle('Coco')) }, null],
      // "a black-and-white film noir": mood focus, but the text names a style.
      [{ queryVector: fixtureVector(byTitle('Seven')), moodId: 'dark_gritty', axisTarget: { tone: 1 }, namesTopic: true }, null],
    ];
    for (const [request, s] of requests) {
      for (const birthYear of [1960, 2016]) for (const { plain, aged } of both(request, birthYear, s)) expect(aged).toEqual(plain);
    }
  });

  it('gives text that names only axes ("slow and dark") the era term: it runs in mood focus', () => {
    const request = { queryVector: fixtureVector(byTitle('Seven')), axisTarget: { pace: 0, tone: 1 } };
    expect(requestFocus(input(request).request)).toBe('mood');
    for (const { c, plain, aged } of both(request, 1960)) expect(aged.score).toBeCloseTo(plain.score + era(c, 1960), 5);
  });

  it('adds the kids-mood and family terms on top of the era term for a child with no taste', () => {
    for (const { c, plain, aged } of both({ moodId: 'funny' }, 2016)) {
      expect(aged.score).toBeCloseTo(plain.score + era(c, 2016) + kids(c) + family(c), 5);
      expect(aged.components.kidsMood).toBeCloseTo(kids(c), 5);
      expect(aged.components.kidsFamily).toBe(family(c));
    }
    const terms = both({ moodId: 'funny' }, 2016).map(({ aged }) => aged.components.kidsFamily);
    expect(terms).toContain(0);
    expect(terms).toContain(-W.kidsFamily);
  });

  it('gives a teen and an adult no kids-mood and no family term', () => {
    for (const birthYear of [2012, 1990]) {
      for (const { c, plain, aged } of both({ moodId: 'funny' }, birthYear)) {
        expect(aged.components).not.toHaveProperty('kidsMood');
        expect(aged.components).not.toHaveProperty('kidsFamily');
        expect(aged.score).toBeCloseTo(plain.score + era(c, birthYear), 5);
      }
    }
  });

  it('halves both terms at ten films that shape the taste', () => {
    const c = fixtureCandidates.find((x) => x.id === byTitle('My Neighbor Totoro'))!;
    const at = (ratedCount: number) => scoreCandidate(c, scoringContext(input({ moodId: 'funny' }, { viewer: viewer(2016), ratedCount }), W)).components;
    expect(at(0).era).toBeLessThan(0);
    expect(at(10).era).toBeCloseTo(at(0).era! / 2, 5);
    expect(at(10).kidsMood).toBeCloseTo(at(0).kidsMood! / 2, 5);
  });

  it('keeps the family term whole as ratings grow: it is a rule for a child, not a taste prior', () => {
    const c = fixtureCandidates.find((x) => x.mood && !familyLeaning(x))!;
    const at = (ratedCount: number) => scoreCandidate(c, scoringContext(input({ moodId: 'funny' }, { viewer: viewer(2016), ratedCount }), W)).components.kidsFamily;
    expect(at(0)).toBe(-W.kidsFamily);
    expect(at(30)).toBe(-W.kidsFamily);
  });
});

describe('stated taste', () => {
  const W = DEFAULT_WEIGHTS;
  const NONE: StatedTaste = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
  const stated = (s: Partial<StatedTaste>) => ({ ...NONE, ...s });
  const score = (request: Parameters<typeof input>[0], profile: Parameters<typeof input>[1] = {}, seed: Candidate | null = null) =>
    fixtureCandidates.map((c) => scoreCandidate(c, scoringContext(input(request, profile), W, seed)));

  it('adds the loved-genre term to the score of a bare mood only, never to the fit score', () => {
    const plain = score({ moodId: 'cozy' });
    const loved = score({ moodId: 'cozy' }, { stated: stated({ lovedGenres: ['comedy'] }) });
    fixtureCandidates.forEach((c, i) => {
      const term = c.genres.includes('comedy') ? W.aboutGenre : 0;
      expect(loved[i]!.fitScore).toBe(plain[i]!.fitScore);
      expect(loved[i]!.components.statedGenre).toBe(term);
      expect(loved[i]!.score).toBeCloseTo(plain[i]!.score + term, 6);
    });
    const shrunk = score({ moodId: 'cozy' }, { stated: stated({ lovedGenres: ['comedy'] }), ratedCount: 10 });
    const comedy = fixtureCandidates.findIndex((c) => c.genres.includes('comedy'));
    expect(shrunk[comedy]!.components.statedGenre).toBeCloseTo(W.aboutGenre / 2, 6);
  });

  it('gives a seed, a genre request and topic text no stated term and no ceiling', () => {
    const seed = fixtureCandidates.find((c) => c.id === byTitle('Arrival'))!;
    const answers = { stated: stated({ lovedGenres: ['comedy'], eras: ['classics'], watchWith: ['partner'], intensity: 'gentle' }) };
    const requests: Array<[Parameters<typeof input>[0], Candidate | null]> = [
      [{ seed: { filmId: seed.id, modifiers: [] } }, seed],
      [{ genres: ['comedy'], queryVector: fixtureVector(byTitle('Chef')) }, null],
      [{ queryVector: fixtureVector(byTitle('Seven')), moodId: 'dark_gritty', axisTarget: { tone: 1 }, namesTopic: true }, null],
    ];
    for (const [request, s] of requests) {
      expect(score(request, answers, s)).toEqual(score(request, {}, s));
      expect(buildFilters(input(request, answers), s).ceiling).toBeNull();
    }
  });

  it('replaces the inferred era term with the stated era', () => {
    const viewer = { birthYear: 1990, refYear: 2026 };
    const scored = score({ moodId: 'moving' }, { viewer, stated: stated({ eras: ['classics'] }) });
    fixtureCandidates.forEach((c, i) => {
      expect(scored[i]!.components.era).toBe(0);
      expect(scored[i]!.components.statedEra).toBe(c.year! < 1970 ? W.aboutEra : 0);
    });
    expect(scored.some((s) => s.components.statedEra === W.aboutEra)).toBe(true);
  });

  it('keeps the kids-mood and family terms of a child with stated eras', () => {
    const child = { viewer: { birthYear: 2016, refYear: 2026 } };
    const plain = score({ moodId: 'funny' }, child);
    const withEras = score({ moodId: 'funny' }, { ...child, stated: stated({ eras: ['2010s_now'] }) });
    withEras.forEach((s, i) => {
      expect(s.components.kidsMood).toBe(plain[i]!.components.kidsMood);
      expect(s.components.kidsFamily).toBe(plain[i]!.components.kidsFamily);
    });
  });

  it('leans by watch company when the request names no company, or names couple beside a partner answer', () => {
    const answers = { stated: stated({ watchWith: ['partner', 'kids'] }) };
    expect(score({ moodId: 'cozy', company: undefined }, answers).every((s) => s.components.company != null)).toBe(true);
    expect(score({ moodId: 'cozy', company: 'couple' }, answers).every((s) => s.components.company != null)).toBe(true);
    for (const s of score({ moodId: 'cozy', company: 'solo' }, answers)) expect(s.components).not.toHaveProperty('company');
    for (const s of score({ moodId: 'cozy', company: undefined }, { stated: stated({ watchWith: ['alone'] }) })) expect(s.components).not.toHaveProperty('company');
  });

  it('adds half the kids lean to the score of family films, beside other company on a bare mood that names no company', () => {
    const plain = score({ moodId: 'cozy' });
    const mixed = score({ moodId: 'cozy', company: undefined }, { stated: stated({ watchWith: ['partner', 'kids'] }), ratedCount: 40 });
    fixtureCandidates.forEach((c, i) => {
      expect(mixed[i]!.components.withKids).toBe(familyFilm(c) ? W.aboutKids / 2 : 0);
      expect(mixed[i]!.fitScore).toBe(plain[i]!.fitScore);
    });
    expect(mixed.some((s) => s.components.withKids === W.aboutKids / 2) && mixed.some((s) => s.components.withKids === 0)).toBe(true);
    // A film with a family-leaning genre but without the family signal gets no lean.
    expect(fixtureCandidates.some((c) => familyLeaning(c) && !familyFilm(c))).toBe(true);
    const kidsOnly = { stated: stated({ watchWith: ['kids'] }) };
    for (const company of [undefined, 'kids', 'solo', 'couple'] as const) {
      for (const s of score({ moodId: 'cozy', company }, kidsOnly)) expect(s.components).not.toHaveProperty('withKids');
    }
    for (const s of score({ moodId: 'cozy', company: undefined, namesTopic: true }, { stated: stated({ watchWith: ['partner', 'kids'] }) })) expect(s.components).not.toHaveProperty('withKids');
  });

  it('counts the company once: a chip that matches the answers equals no chip, and without answers every chip but kids ranks the same', () => {
    for (const moodId of MOODS.map((m) => m.id)) {
      const picks = (company: 'solo' | 'couple' | 'kids' | undefined, profile: Parameters<typeof input>[1] = {}) => rank(fixtureCandidates, input({ moodId, company }, profile)).items;
      expect(picks('couple')).toEqual(picks('solo'));
      expect(picks(undefined)).toEqual(picks('solo'));
      const partner = { stated: stated({ watchWith: ['partner'] }) };
      expect(picks('couple', partner)).toEqual(picks(undefined, partner));
      const kidsOnly = { stated: stated({ watchWith: ['kids'] }) };
      expect(picks(undefined, kidsOnly).map((i) => i.filmId)).toEqual(picks('kids').map((i) => i.filmId));
      expect(picks('solo', kidsOnly)).toEqual(picks('solo'));
    }
  });

  it('gives the same picks for answers that change nothing as for no answers', () => {
    for (const m of ['cozy', 'tense', 'epic'] as const) {
      const none = rank(fixtureCandidates, input({ moodId: m }));
      const inert = rank(fixtureCandidates, input({ moodId: m }, { stated: stated({ watchWith: ['alone'], intensity: 'anything' }) }));
      expect(inert.items).toEqual(none.items);
    }
  });
});
