import { describe, expect, it } from 'vitest';
import { percentiles } from '../../data/axes/zero-shot.ts';
import { buildFilters, compareQids, familyFilm, passesFilters, tagged } from '../filters.ts';
import { chooseFresh, noFreshPick, peerRank } from '../fresh-pick.ts';
import { MOOD_IDS } from '../moods.ts';
import { wellFitting } from '../mmr.ts';
import { fetchScales, recommend } from '../recommend.ts';
import { moodTarget, scoreCandidate, scoringContext } from '../score.ts';
import type { Axes, Candidate, CandidateSource, FreshFigures, MoodId, RecommendInput, StatedTaste } from '../types.ts';
import { DEFAULT_WEIGHTS } from '../weights.ts';
import { byTitle, fixtureTaggedCandidates as films, fixtureTaggedSource, input } from './fixture-source.ts';

const DAY = '2026-12-25';
const MOOD: MoodId = 'tense';
const dated = (request: Partial<RecommendInput['request']>, profile: Partial<RecommendInput['profile']> = {}): RecommendInput => ({ ...input(request, profile), today: DAY });
const answers = (over: Partial<StatedTaste>): StatedTaste => ({ watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null, ...over });
const ctxOf = (i: RecommendInput) => scoringContext(i, DEFAULT_WEIGHTS);

/** The films of the fixture that a request may rank, the best mood match first. */
const byMood = (i: RecommendInput) =>
  films
    .filter((c) => passesFilters(c, buildFilters(i)))
    .map((c) => scoreCandidate(c, ctxOf(i)))
    .sort((a, b) => b.components.mood - a.components.mood || compareQids(a.candidate.id, b.candidate.id));

const tense = byMood(dated({ moodId: MOOD }));
const best = tense[0]!.candidate;
const worst = tense.at(-1)!.candidate;
/** A fresh copy of a fixture film. Its low catalog percentiles keep it out of the ranked picks. */
const fresh = (n: number, like: Candidate = best, over: Partial<Candidate> = {}): Candidate => ({
  ...like,
  id: `Q${9_000_000 + n}`,
  releaseDate: '2026-03-13',
  year: 2026,
  seriesQid: null,
  popPct: 0,
  qualityPct: 0,
  views30d: 1000,
  quality: 0.5,
  ...over,
});
/** A film that fits no set: no stored fit, and the opposite of the axes the mood asks for. */
const misfit = (n: number) => {
  const axes = Object.fromEntries(Object.entries(moodTarget(MOOD)).map(([k, v]) => [k, v > 0.5 ? 0 : 1])) as unknown as Axes;
  return fresh(n, best, { mood: { ...best.mood!, axes, fits: {} } });
};
const run = (added: readonly Candidate[], i: RecommendInput = dated({ moodId: MOOD }), base: readonly Candidate[] = films) => recommend(i, { source: fixtureTaggedSource([...base, ...added]) });

describe('the ranked picks beside a fresh pick', () => {
  it('stay byte-identical with and without the date and the option, for every mood', async () => {
    const source = fixtureTaggedSource([...films, ...MOOD_IDS.map((id, n) => fresh(n, byMood(dated({ moodId: id }))[0]!.candidate))]);
    let picks = 0;
    for (const moodId of MOOD_IDS) {
      const withDate = await recommend(dated({ moodId }), { source });
      const texts = [withDate, await recommend(input({ moodId }), { source }), await recommend(dated({ moodId }), { source, freshPick: false })].map((r) => JSON.stringify(r.items));
      expect(new Set(texts).size, moodId).toBe(1);
      if (withDate.freshPick) picks++;
      expect(withDate.items.map((x) => x.filmId)).not.toContain(withDate.freshPick?.filmId);
    }
    expect(picks).toBeGreaterThan(6);
  });

  it('come without any fresh read or field when the option is off', async () => {
    const closed = (): never => {
      throw new Error('read');
    };
    const source: CandidateSource = { ...fixtureTaggedSource([...films, fresh(1)]), freshCandidates: closed, freshCohort: closed };
    const result = await recommend(dated({ moodId: MOOD }), { source, freshPick: false });
    expect(Object.keys(result).filter((k) => /fresh/i.test(k))).toEqual([]);
    await expect(recommend(dated({ moodId: MOOD }), { source })).rejects.toThrow('read');
    // A request that a test refuses makes no fresh read either, and one without a day keeps the older answer whole.
    expect((await recommend(dated({}), { source })).noFreshPick).toBe('no-mood');
    expect(await recommend(input({ moodId: MOOD }), { source })).toEqual(await recommend(input({ moodId: MOOD }), { source, freshPick: false }));
    expect(noFreshPick(input({ moodId: MOOD }), buildFilters(input({ moodId: MOOD })), [])).toBe('no-date');
  });
});

describe('the choice of the fresh film', () => {
  it('goes by the figures among the fresh films, not by the catalog percentiles', async () => {
    const known = fresh(1, best, { popPct: 0.1, qualityPct: 0.1, views30d: 10, quality: 0.1 });
    const talkedAbout = fresh(2, best, { views30d: 9000, quality: 0.9 });
    const { freshPick, freshLeft } = await run([known, talkedAbout]);
    expect(freshPick).toMatchObject({ filmId: talkedAbout.id, setSize: 30, components: { popularity: 1, quality: 1 }, runnerUp: { filmId: known.id, components: { popularity: 0, quality: 0 } } });
    expect(freshLeft).toEqual([2, 2]);
  });

  it('gives a tie to the lower numeric id', async () => {
    expect((await run([fresh(20), fresh(3), fresh(100)])).freshPick).toMatchObject({ filmId: 'Q9000003', runnerUp: { filmId: 'Q9000020' } });
  });

  it('takes a film at the floor of the best 30 before a better scored one below it, and widens once', async () => {
    const i = dated({ moodId: MOOD });
    const scored = byMood(i);
    const floor = Math.min(...wellFitting(scored, 30).map((s) => s.components.mood));
    const at = scored.find((s) => s.components.mood === floor)!.candidate;
    const below = scored.find((s) => s.components.mood < floor && !familyFilm(s.candidate))!.candidate;
    const cohort = [fresh(1, at, { views30d: 1, quality: 0 }), fresh(2, below, { views30d: 9000, quality: 1 })];
    const pool = { input: i, filters: buildFilters(i), picked: [], scored, ctx: ctxOf(i), cohort };
    const [narrow, wide] = cohort.map((film) => chooseFresh({ ...pool, fresh: [film] }).freshPick!);
    expect([narrow!.setSize, wide!.setSize]).toEqual([30, 90]);
    expect(wide!.score).toBeGreaterThan(narrow!.score);
    expect(chooseFresh({ ...pool, fresh: cohort })).toMatchObject({ freshPick: { filmId: 'Q9000001', setSize: 30, runnerUp: null }, freshLeft: [1, 2] });

    const low = fresh(2, worst, { views30d: 9000, quality: 1 });
    // The guards run before the widening: a seen film at 30 does not hold the set there.
    const seen = await run([fresh(1), low], dated({ moodId: MOOD }, { excludeIds: new Set(['Q9000001']) }));
    expect(seen).toMatchObject({ freshPick: { filmId: low.id, setSize: 90, runnerUp: null }, freshLeft: [0, 1] });
  });

  it('sets the floor by the lowest mood component of the well-fitting set, ties included', () => {
    const i = dated({ moodId: MOOD });
    const scored = byMood(i);
    const floor = Math.min(...wellFitting(scored, 30).map((s) => s.components.mood));
    const at = scored.find((s) => s.components.mood === floor)!.candidate;
    const below = scored.find((s) => s.components.mood < floor && !familyFilm(s.candidate))!.candidate;
    const choose = (film: Candidate) => chooseFresh({ input: i, filters: buildFilters(i), picked: [], scored, ctx: ctxOf(i), fresh: [film], cohort: [film] });
    expect(choose(fresh(1, at)).freshPick?.setSize).toBe(30);
    expect(choose(fresh(1, below)).freshPick?.setSize).toBe(90);
    // Below the floor of the best 90 there is no third step.
    expect(choose(misfit(1))).toEqual({ noFreshPick: 'no-film', freshLeft: [0, 0] });
  });

  it('finds a film that the ranking never retrieved', async () => {
    const i = dated({ moodId: MOOD });
    const added = [fresh(1, best, { popPct: null, qualityPct: null })];
    const source = fixtureTaggedSource([...films, ...added]);
    const blind: CandidateSource = { ...source, candidates: async (q) => (await source.candidates(q)).filter((c) => c.id !== added[0]!.id) };
    expect((await recommend(i, { source: blind })).freshPick?.filmId).toBe(added[0]!.id);
  });

  it('gives a film without a figure the lowest rank among the fresh films, and 0 when none has one', async () => {
    const figures = (views: Array<number | null>) => views.map((views30d, n) => fresh(n + 1, best, { views30d }));
    const lowest = async (views: Array<number | null>) => {
      const i = dated({ moodId: MOOD });
      const added = figures(views);
      const { freshPick } = chooseFresh({ input: i, filters: buildFilters(i), picked: [], scored: byMood(i), ctx: ctxOf(i), fresh: added.slice(-1), cohort: added });
      return freshPick!.components.popularity;
    };
    expect(await lowest([5, 5, 9, null])).toBe(await lowest([5, 9, 5]));
    expect(await lowest([5, 5, 9, null])).toBeGreaterThan(0);
    expect(await lowest([7, null])).toBe(0.5);
    expect(await lowest([null, null])).toBe(0);
  });

  it('ranks a figure exactly as the catalog percentiles do', () => {
    for (const figures of [[3], [3, 3], [5, 1, 5, 9, 5, 0.25, 7], Array.from({ length: 300 }, (_, i) => (i * 37) % 101)]) {
      expect(figures.map(peerRank(figures))).toEqual(percentiles(figures));
    }
  });

  it('scores a profile request on the catalog scales of the ordinary ranking', async () => {
    const film = fresh(1, best, { popPct: 0.5, qualityPct: 0.5 });
    const source = fixtureTaggedSource([...films, film]);
    const i = dated({ moodId: MOOD }, { taste: films.find((c) => c.id === byTitle('Paddington 2'))!.embedding, ratedCount: 20 });
    const { freshPick } = await recommend(i, { source });
    // Alone among the fresh films it has both ranks at 0.5, as in the catalog.
    const ordinary = scoreCandidate(film, scoringContext(i, DEFAULT_WEIGHTS, null, await fetchScales(source, i, null, [])));
    expect(freshPick).toMatchObject({ filmId: film.id, score: ordinary.score, components: ordinary.components });
    expect(scoreCandidate(film, ctxOf(i)).score).not.toBe(ordinary.score);
  });

  it('never takes a family film, a film without tags, a seen or excluded one, one over the runtime limit, a ranked pick or a date known only to the year', async () => {
    const i = dated({ moodId: MOOD, maxRuntimeMin: 125, excludeIds: ['Q9000005'] }, { excludeIds: new Set(['Q9000004']) });
    const family = fresh(1, best, { minAge: 8, genres: ['family'], mood: { ...best.mood!, axes: { ...best.mood!.axes, intensity: 0.5 }, family: true, ageMin: 6, known: true } });
    const untagged = fresh(2, best, { mood: { ...best.mood!, family: null, ageMin: null } });
    expect([familyFilm(family), tagged(untagged)]).toEqual([true, false]);
    const short = { runtimeMin: 100 };
    const out = [{ ...family, ...short }, { ...untagged, ...short }, fresh(4, best, short), fresh(5, best, short), fresh(6, best, { runtimeMin: 126 }), fresh(7, best, { ...short, releaseDate: '2026-01-01' }), fresh(9, best, { runtimeMin: null })];
    const ranked = fresh(8, best, { ...short, popPct: 1, qualityPct: 1 });
    const source = fixtureTaggedSource([...films, ...out, ranked]);
    const { items } = await recommend(i, { source, freshPick: false });
    const scored = byMood(i);
    const pool = { input: i, filters: buildFilters(i), scored, ctx: ctxOf(i), cohort: [] as FreshFigures[] };
    // Handed to the chooser directly, so each guard is its own and not the source's.
    expect(chooseFresh({ ...pool, picked: [ranked], fresh: [...out, ranked] })).toEqual({ noFreshPick: 'no-film', freshLeft: [0, 0] });
    expect(chooseFresh({ ...pool, picked: [], fresh: [...out, ranked] }).freshPick?.filmId).toBe(ranked.id);
    expect(items.map((x) => x.filmId)).toContain(ranked.id);
  });
});

describe('a request without a fresh pick', () => {
  const seed = { filmId: byTitle('Arrival'), modifiers: [] };
  const rows: Array<[string, RecommendInput, string]> = [
    ['no mood', dated({}), 'no-mood'],
    ['a seed', dated({ moodId: MOOD, seed }), 'seed'],
    ['the films of a person', dated({ moodId: MOOD, onlyIds: films.map((c) => c.id) }), 'person'],
    ['a topic in the text', dated({ moodId: MOOD, namesTopic: true }), 'topic'],
    ['a genre', dated({ moodId: MOOD, genres: ['drama'] }), 'topic'],
    ['a named genre', dated({ moodId: MOOD, namedGenres: ['crime'] }), 'topic'],
    ['a decade', dated({ moodId: MOOD, years: { from: 1990, to: 2019 } }), 'years'],
    ['new films', dated({ moodId: MOOD, released: { from: '2024-12-25', to: DAY } }), 'years'],
    ['the With-kids choice', dated({ moodId: MOOD, company: 'kids' }), 'kids'],
    ['kids in the answers and no company', dated({ moodId: MOOD, company: undefined }, { stated: answers({ watchWith: ['kids'] }) }), 'kids'],
    ['kids in the answers and another company', dated({ moodId: MOOD, company: 'solo' }, { stated: answers({ watchWith: ['partner', 'kids'] }) }), 'kids'],
    ['a child', dated({ moodId: MOOD }, { viewer: { birthYear: 2016, refYear: 2026 } }), 'minor'],
    ['a viewer of 17', dated({ moodId: MOOD }, { viewer: { birthYear: 2008, refYear: 2026 } }), 'minor'],
    ['only older eras in the answers', dated({ moodId: MOOD }, { stated: answers({ eras: ['classics', '1990s_2000s'] }) }), 'eras'],
    ['fewer than five picks', dated({ moodId: MOOD, k: 4 }), 'short-list'],
    ['a list without the films', dated({ moodId: MOOD, maxRuntimeMin: 80 }), 'short-list'],
  ];
  for (const [name, i, reason] of rows) {
    it(`${name}: ${reason}`, async () => {
      const result = await run([fresh(1)], i);
      expect([result.noFreshPick, result.freshPick]).toEqual([reason, undefined]);
    });
  }

  it('gives the first reason when several hold', async () => {
    const all = dated({ moodId: MOOD, seed, genres: ['drama'], years: { from: 1990, to: 1999 }, company: 'kids', k: 2 });
    expect((await run([fresh(1)], all)).noFreshPick).toBe('seed');
    expect((await run([fresh(1)], { ...all, request: { ...all.request, seed: undefined } })).noFreshPick).toBe('topic');
  });

  it('is one without a fresh film that fits', async () => {
    expect(await run([])).toMatchObject({ noFreshPick: 'no-film', freshLeft: [0, 0] });
  });

  it('is not one with a couple, a runtime limit, a ruled-out genre, lesser-known films, seen films or eras up to now', async () => {
    const open = [
      dated({ moodId: MOOD, company: 'couple' }),
      dated({ moodId: MOOD, maxRuntimeMin: 170 }),
      dated({ moodId: MOOD, withoutGenres: ['western'] }),
      dated({ moodId: MOOD, lesserKnown: true }),
      // Text that only describes a feel names no topic.
      dated({ moodId: MOOD, queryVector: best.embedding }),
      dated({ moodId: MOOD, excludeIds: [worst.id] }),
      dated({ moodId: MOOD, axisBounds: { tone: { max: 1 } } }),
      dated({ moodId: MOOD }, { stated: answers({ eras: ['classics', '2010s_now'], watchWith: ['partner'] }) }),
      dated({ moodId: MOOD }, { viewer: { birthYear: 1980, refYear: 2026 } }),
    ];
    for (const i of open) expect((await run([fresh(1)], i)).freshPick?.filmId).toBe('Q9000001');
  });

  it('is one with a fresh film at place one or two, and not with one at place four', async () => {
    const i = dated({ moodId: MOOD });
    const { items } = await run([]);
    const at = async (place: number) => {
      const id = items[place - 1]!.filmId;
      return run([fresh(1)], i, films.map((c) => (c.id === id ? { ...c, releaseDate: '2026-02-20' } : c)));
    };
    expect((await at(1)).noFreshPick).toBe('covered');
    expect((await at(2)).noFreshPick).toBe('covered');
    const fourth = await at(4);
    expect(fourth.items).toEqual(items);
    expect(fourth.freshPick?.filmId).toBe('Q9000001');
  });
});
