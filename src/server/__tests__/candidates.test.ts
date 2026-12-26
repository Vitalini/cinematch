import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { derive } from '../../data/derive.ts';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { loadFixture } from '../../db/load-fixture.ts';
import { film, filmMood, profile, reaction } from '../../db/schema.ts';
import { byTitle, fixtureCandidates, fixtureTaggedCandidates, fixtureTags, fixtureVector, input } from '../../engine/__tests__/fixture-source.ts';
import { NO_RULE } from '../../engine/age.ts';
import { buildFilters, familyFilm, passesFilters } from '../../engine/filters.ts';
import { freshWindow } from '../../engine/fresh.ts';
import { createMemorySource } from '../../engine/memory-source.ts';
import { recommend } from '../../engine/recommend.ts';
import type { Candidate, CandidateQuery, CandidateSource, Filters, RecommendInput, StatedTaste } from '../../engine/types.ts';
import { moodTarget } from '../../engine/score.ts';
import { MOOD_GENRES } from '../../engine/moods.ts';
import { createMemoryBackedSource, createPgSource, vectorLiteral } from '../candidates.ts';
import { createScaleCache, SCALE_CACHE_MAX_ENTRIES, scaleKey, type ScaleRef } from '../scale-cache.ts';
import { catalogKnowsAWord, contentWords, namedGenres, namesTopic, nothingRead, parseText, wordAxes } from '../parse-text.ts';
import { loadTextNames, type TextNames } from '../text-names.ts';
import { buildProfile } from '../build-profile.ts';
import { loadProfile } from '../profile.ts';

let h: DbHandle;
let pg: CandidateSource;
let memory: CandidateSource;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixture(h.db);
  await h.db.insert(filmMood).values(
    fixtureTags.map((t) => ({ filmId: t.film_id, ...t.axes, moods: t.moods, familyOk: t.family_ok, method: t.method, methodVersion: t.method_version })),
  );
  await derive(h.db);
  pg = createPgSource(h.db);
  memory = await createMemoryBackedSource(h.db);
}, 60_000);
afterAll(async () => {
  await h.close();
});

const ids = (cs: Array<{ id: string }>) => cs.map((c) => c.id);
const arrival = () => byTitle('Arrival');
const NO_ANSWERS: StatedTaste = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null };

const requests: Array<[string, RecommendInput]> = [
  ['no filters', input()],
  ['runtime 100', input({ maxRuntimeMin: 100 })],
  ['kids', input({ company: 'kids' })],
  ['kids, cozy, runtime 95', input({ company: 'kids', moodId: 'cozy', maxRuntimeMin: 95 })],
  ['named genres', input({ genres: ['horror', 'science_fiction'], maxRuntimeMin: 120 })],
  ['excluded films', input({ moodId: 'tense' }, { excludeIds: new Set([byTitle('Prisoners'), byTitle('Sicario'), byTitle('Speed')]) })],
  ['kids by age', input({}, { viewer: { birthYear: 2016, refYear: 2026 } })],
  ['teen 13', input({ moodId: 'tense' }, { viewer: { birthYear: 2012, refYear: 2026 } })],
  ['teen 17', input({}, { viewer: { birthYear: 2008, refYear: 2026 } })],
  ['never drama', input({ moodId: 'moving' }, { stated: { ...NO_ANSWERS, neverGenres: ['drama'] } })],
  ['never thriller, crime named', input({ namedGenres: ['crime'] }, { stated: { ...NO_ANSWERS, neverGenres: ['thriller'] } })],
  ['never horror and romance, horror named', input({ genres: ['horror'], namedGenres: ['horror'] }, { stated: { ...NO_ANSWERS, neverGenres: ['horror', 'romance', 'thriller'] } })],
  ['gentle', input({ moodId: 'adrenaline' }, { stated: { ...NO_ANSWERS, intensity: 'gentle' } })],
  ['some tension', input({}, { stated: { ...NO_ANSWERS, intensity: 'some_tension' } })],
  ['the 2010s', input({ years: { from: 2010, to: 2019 } })],
  ['not scary, horror named', input({ withoutGenres: ['horror'], namedGenres: ['horror'] })],
  ['slow and not dark', input({ axisBounds: { pace: { max: 0.5 }, tone: { max: 0.5 } } })],
  ['fast-paced', input({ axisBounds: { pace: { min: 0.5 } } })],
  ["a director's films", input({ onlyIds: ['Prisoners', 'Sicario', 'Arrival', 'Dune'].map(byTitle) })],
];

describe('candidate source: SQL and engine filters agree on the fixture DB', () => {
  for (const [name, req] of requests) {
    it(name, async () => {
      const filters = buildFilters(req);
      const q: CandidateQuery = { vector: fixtureVector(arrival()), target: req.request.moodId ? moodTarget(req.request.moodId) : null, moodId: req.request.moodId ?? null, filters, limit: 1000 };
      const expected = fixtureCandidates.filter((c) => passesFilters(c, filters)).map((c) => c.id).sort();
      expect(ids(await pg.candidates(q)).sort()).toEqual(expected);
      expect(ids(await memory.candidates(q)).sort()).toEqual(expected);
      if (req.profile.viewer) expect(expected.length).toBeGreaterThan(0);
      if (req.profile.viewer) expect(expected.length).toBeLessThan(fixtureCandidates.length);
    });
  }

  it('d6: leaves a genre out by the wider kinds too, and never asks by them', async () => {
    const [item, lead, plain] = fixtureCandidates.filter((c) => c.genres.includes('comedy') && !c.genres.includes('romance')).map((c) => c.id) as [string, string, string];
    const own = [item, lead, plain];
    const set = (id: string, kinds: { kindBuckets?: string[] | null; leadKinds?: string[] | null }) => h.db.update(film).set(kinds).where(eq(film.id, id));
    try {
      await set(item, { kindBuckets: ['comedy', 'romance'] });
      await set(lead, { leadKinds: ['romance'], kindBuckets: null });
      await set(plain, { leadKinds: null, kindBuckets: null });
      for (const source of [createPgSource(h.db), await createMemoryBackedSource(h.db)]) {
        const found = async (request: Partial<RecommendInput['request']>, stated?: StatedTaste) =>
          ids(await source.candidates({ vector: fixtureVector(arrival()), target: null, moodId: null, filters: buildFilters(input({ ...request, onlyIds: own }, stated && { stated })), limit: 1000 })).sort();
        expect(await found({ withoutGenres: ['romance'] })).toEqual([plain]);
        expect(await found({}, { ...NO_ANSWERS, neverGenres: ['romance'] })).toEqual([plain]);
        expect(await found({ genres: ['romance'] })).toEqual([]);
        expect(await found({ genres: ['comedy'] })).toEqual([...own].sort());
      }
    } finally {
      for (const id of own) await set(id, { kindBuckets: [], leadKinds: [] });
    }
  });

  it('holds a country, a language and the bound of less widely known, on films that miss the fact too', async () => {
    const facts: Array<Partial<Candidate>> = [
      { countryCodes: ['US', 'FR'], languageCodes: ['en'], popPct: 0.75 },
      { countryCodes: ['FR'], languageCodes: ['fr', 'en'], popPct: 0.7501 },
      { countryCodes: ['US'], languageCodes: ['en'], popPct: 0 },
      { countryCodes: ['Q99999999'], languageCodes: ['Q99999998'], popPct: 1 },
      { countryCodes: [], languageCodes: [], popPct: null },
      { countryCodes: null, languageCodes: null, popPct: 0.1, runtimeMin: null },
      { countryCodes: ['FR'], languageCodes: ['fr'], popPct: 0.1, lane: 'fresh' },
    ];
    const changed = fixtureCandidates.slice(0, facts.length).map((c, i) => ({ ...c, ...facts[i] }));
    const own = ids(changed);
    const saved = await h.db.select({ id: film.id, countryCodes: film.countryCodes, languageCodes: film.languageCodes, popPct: film.popPct, runtimeMin: film.runtimeMin, lane: film.lane }).from(film).where(inArray(film.id, own));
    const store = (c: { id: string } & Pick<Candidate, 'popPct' | 'runtimeMin' | 'lane' | 'countryCodes' | 'languageCodes'>) =>
      h.db.update(film).set({ countryCodes: c.countryCodes as string[] | null, languageCodes: c.languageCodes as string[] | null, popPct: c.popPct, runtimeMin: c.runtimeMin, lane: c.lane }).where(eq(film.id, c.id));
    const cases: Array<[Partial<RecommendInput['request']>, number[]]> = [
      [{ origins: [{ kind: 'country_in', codes: ['FR'] }] }, [0, 1, 6]],
      [{ origins: [{ kind: 'country_out', codes: ['US'] }] }, [1, 3, 6]],
      [{ origins: [{ kind: 'country_in', codes: ['US', 'FR'] }] }, [0, 1, 2, 6]],
      [{ origins: [{ kind: 'country_in', codes: ['FR'] }, { kind: 'country_out', codes: ['US'] }] }, [1, 6]],
      [{ origins: [{ kind: 'language_in', codes: ['fr'] }] }, [1, 6]],
      [{ origins: [{ kind: 'language_out', codes: ['en'] }] }, [3, 6]],
      [{ lesserKnown: true }, [0, 2, 5]],
      [{ maxRuntimeMin: 1000 }, [0, 1, 2, 3, 4, 6]],
    ];
    try {
      for (const c of changed) await store(c);
      for (const [request, at] of cases) {
        const filters = buildFilters(input({ ...request, onlyIds: own }));
        const want = at.map((i) => own[i]!).sort();
        const name = JSON.stringify(request);
        expect(ids(changed.filter((c) => passesFilters(c, filters))).sort(), `engine: ${name}`).toEqual(want);
        expect(ids(await pg.candidates({ vector: null, target: null, moodId: null, filters, limit: 1000 })).sort(), `SQL: ${name}`).toEqual(want);
      }
    } finally {
      for (const r of saved) await store(r as Parameters<typeof store>[0]);
    }
  });

  it('finds the same family films in SQL as the family signal', async () => {
    const filters = buildFilters(input({ company: 'kids' }));
    const expected = fixtureCandidates.filter(familyFilm).map((c) => c.id).sort();
    expect(expected).toHaveLength(5);
    expect(ids(await pg.candidates({ vector: null, target: null, moodId: null, filters, limit: 1000 })).sort()).toEqual(expected);
  });

  it('admits an animated film without a family bucket only when rated G or PG, in SQL as the engine does', async () => {
    const filters = buildFilters(input({ company: 'kids' }));
    // Mild fixture films without horror or war, turned into animated films without a family bucket at G, PG, PG-13 and unrated.
    const mild = fixtureCandidates.filter((c) => c.mood && familyFilm({ ...c, genres: ['family'], minAge: null })).slice(0, 4);
    expect(mild).toHaveLength(4);
    const changed = mild.map((c, i) => ({ ...c, genres: ['animation', 'fantasy'], minAge: [0, 8, 13, null][i]! }));
    const saved = await h.db.select({ id: film.id, genreBuckets: film.genreBuckets, minAge: film.minAge }).from(film).where(inArray(film.id, ids(mild)));
    try {
      for (const c of changed) await h.db.update(film).set({ genreBuckets: c.genres, minAge: c.minAge }).where(eq(film.id, c.id));
      const all = fixtureCandidates.map((c) => changed.find((x) => x.id === c.id) ?? c);
      const expected = all.filter(familyFilm).map((c) => c.id).sort();
      expect(changed.filter(familyFilm).map((c) => c.minAge)).toEqual([0, 8]);
      expect(ids(await pg.candidates({ vector: null, target: null, moodId: null, filters, limit: 1000 })).sort()).toEqual(expected);
    } finally {
      for (const r of saved) await h.db.update(film).set({ genreBuckets: r.genreBuckets, minAge: r.minAge }).where(eq(film.id, r.id));
    }
  });

  it('judges a film without a mood row by its genres under the ceiling, in SQL as the engine does', async () => {
    const bare = new Set(fixtureCandidates.filter((_, i) => i % 2 === 0).map((c) => c.id));
    const saved = await h.db.select().from(filmMood).where(inArray(filmMood.filmId, [...bare]));
    await h.db.delete(filmMood).where(inArray(filmMood.filmId, [...bare]));
    try {
      const films = fixtureCandidates.map((c) => (bare.has(c.id) ? { ...c, mood: null } : c));
      for (const intensity of ['gentle', 'some_tension'] as const) {
        const filters = buildFilters(input({}, { stated: { ...NO_ANSWERS, intensity } }));
        const expected = films.filter((c) => passesFilters(c, filters)).map((c) => c.id).sort();
        expect(expected.some((id) => bare.has(id))).toBe(true);
        expect(expected.length).toBeLessThan(films.length);
        expect(ids(await pg.candidates({ vector: fixtureVector(arrival()), target: null, moodId: null, filters, limit: 1000 })).sort()).toEqual(expected);
      }
    } finally {
      await h.db.insert(filmMood).values(saved);
    }
  });

  it('applies the seed axis bounds in SQL as the engine does', async () => {
    const [seed] = await pg.films([arrival()]);
    for (const modifiers of [['lighter'], ['darker'], ['faster']] as const) {
      const filters = buildFilters(input({ seed: { filmId: arrival(), modifiers: [...modifiers] } }), seed);
      const q: CandidateQuery = { vector: fixtureVector(arrival()), target: null, moodId: null, filters, limit: 1000 };
      const expected = fixtureCandidates.filter((c) => passesFilters(c, filters)).map((c) => c.id).sort();
      expect(expected.length).toBeGreaterThan(0);
      expect(expected.length).toBeLessThan(fixtureCandidates.length - 1);
      expect(ids(await pg.candidates(q)).sort()).toEqual(expected);
    }
  });

  it('returns the same top films from both halves as the in-memory scan', async () => {
    const filters = buildFilters(input({ moodId: 'scary' }));
    for (const q of [
      { vector: fixtureVector(arrival()), target: null, moodId: null, filters, limit: 8 },
      { vector: null, target: moodTarget('scary'), moodId: 'scary' as const, filters, limit: 8 },
      { vector: null, target: null, moodId: null, filters, limit: 8 },
    ]) {
      expect(ids(await pg.candidates(q))).toEqual(ids(await memory.candidates(q)));
    }
  });

  it('gives the same picks through pgvector and the memory backend', async () => {
    for (const [, req] of requests) {
      const a = await recommend(req, { source: pg });
      const b = await recommend(req, { source: memory });
      expect(a.items.map((i) => i.filmId)).toEqual(b.items.map((i) => i.filmId));
      expect(a.items.length).toBeGreaterThan(0);
    }
  });

  it('measures the same similarity scales in SQL as in memory, leaving a film reference out', async () => {
    const refs = [
      { vector: fixtureVector(arrival()), film: true },
      { vector: fixtureVector(arrival()), film: false },
    ];
    const [a, b] = await pg.similarityScales(refs);
    const [c, d] = await memory.similarityScales(refs);
    for (const [x, y] of [[a!, c!], [b!, d!]] as const) for (const k of Object.keys(x) as Array<keyof typeof x>) expect(x[k]).toBeCloseTo(y[k], 5);
    expect(a!.max).toBeLessThan(0.999);
    expect(b!.max).toBeCloseTo(1, 5);
    expect(await pg.similarityScales([])).toEqual([]);
  });

  it('returns one scale per reference in order, also when a reference has no other film', async () => {
    const empty = await openDb('memory:');
    try {
      const refs = [
        { vector: fixtureVector(arrival()), film: true },
        { vector: fixtureVector(arrival()), film: false },
      ];
      const got = await createPgSource(empty.db).similarityScales(refs);
      expect(got).toEqual(await createMemorySource([], {}).similarityScales(refs));
      expect(got).toHaveLength(2);
    } finally {
      await empty.close();
    }
  });

  it('reads the mood centroid and films by id', async () => {
    expect((await pg.moodCentroid('cozy'))?.length).toBe(EMBEDDING_DIM);
    expect(await pg.moodCentroid('unknown' as 'cozy')).toBeNull();
    expect(ids(await pg.films([arrival(), 'Q1']))).toEqual([arrival()]);
  });
});

describe('the release date, the lane and the tagged flag of a candidate', () => {
  it('reads them the same way in both sources, and tells a committed tag from a zero-shot one', async () => {
    const [fresh, coco] = [byTitle('Perfect Days'), byTitle('Coco')];
    const own = await openDb('memory:');
    try {
      await loadFixtureCatalog(own.db);
      await own.db.update(film).set({ lane: 'fresh' }).where(eq(film.id, fresh));
      await own.db.update(filmMood).set({ method: 'zero_shot', family: null, tagMinAge: null, known: null }).where(eq(filmMood.filmId, fresh));
      for (const source of [createPgSource(own.db), await createMemoryBackedSource(own.db)]) {
        const films = new Map((await source.films([fresh, coco])).map((c) => [c.id, c]));
        expect(films.get(fresh)).toMatchObject({ releaseDate: '2023-05-25', lane: 'fresh', tagged: false });
        expect(films.get(coco)).toMatchObject({ releaseDate: '2017-11-22', lane: null, tagged: true });
      }
    } finally {
      await own.close();
    }
  });
});

describe('a release bound', () => {
  it('holds the same films in SQL and in the engine, and is never relaxed to fill the list', async () => {
    const own = await openDb('memory:');
    try {
      await loadFixtureCatalog(own.db);
      const dates: Array<[title: string, date: string | null, year: number | null]> = [
        ['Arrival', '2024-12-23', 2024],
        ['Prisoners', '2026-12-23', 2026],
        ['Sicario', '2024-12-22', 2024],
        ['Dune', '2026-12-24', 2026],
        ['Speed', '2025-01-01', 2025],
        ['Perfect Days', '2025-05-05', 2025],
        ['Paddington 2', null, null],
      ];
      const changed = new Map(dates.map(([title, releaseDate, year]) => [byTitle(title), { releaseDate, year }]));
      for (const [id, set] of changed) await own.db.update(film).set(set).where(eq(film.id, id));
      const films = fixtureCandidates.map((c) => ({ ...c, ...changed.get(c.id) }));
      const cases: Array<[RecommendInput, string[]]> = [
        [input({ released: freshWindow('2026-12-23') }), ['Arrival', 'Prisoners', 'Perfect Days']],
        [input({ years: { from: 2025, to: 2025 } }), ['Speed', 'Perfect Days']],
      ];
      for (const source of [createPgSource(own.db), await createMemoryBackedSource(own.db)]) {
        for (const [req, titles] of cases) {
          const want = titles.map(byTitle).sort();
          const filters = buildFilters(req);
          expect(films.filter((c) => passesFilters(c, filters)).map((c) => c.id).sort()).toEqual(want);
          expect(ids(await source.candidates({ vector: null, target: null, moodId: null, filters, limit: 1000 })).sort()).toEqual(want);
          expect((await recommend(req, { source })).items.map((i) => i.filmId).sort()).toEqual(want);
        }
      }
    } finally {
      await own.close();
    }
  }, 60_000);
});

describe('the kids rules on the tagged fixture DB: SQL and engine agree', () => {
  let tagged: DbHandle;
  beforeAll(async () => {
    tagged = await openDb('memory:');
    await loadFixtureCatalog(tagged.db);
  }, 60_000);
  afterAll(async () => {
    await tagged.close();
  });

  const rules: Array<[string, RecommendInput]> = [
    ['With kids', input({ company: 'kids' })],
    ['a child of 7', input({}, { viewer: { birthYear: 2018, refYear: 2026 } })],
    ['a child of 11', input({}, { viewer: { birthYear: 2014, refYear: 2026 } })],
  ];
  const sqlIds = async (filters: Filters) => ids(await createPgSource(tagged.db).candidates({ vector: null, target: null, moodId: null, filters, limit: 1000 })).sort();

  it('admits the same films in SQL as the engine, for the fixture rows and rows changed to reach each branch', async () => {
    // Plot-only, intensity 5, a non-family film at age 10, an unrated family film at age 6 and an
    // unrated row with a family flag but no tag age (untagged in both), on five mild films.
    const changes: Array<{ known?: boolean; intensity?: number; family?: boolean; tagMinAge?: number | null; minAge?: number | null }> = [
      { known: false, family: true, tagMinAge: 6, minAge: null },
      { known: true, family: true, tagMinAge: 6, intensity: 5 },
      { known: true, family: false, tagMinAge: 10, minAge: null },
      { known: true, family: true, tagMinAge: 6, minAge: null },
      { known: true, family: false, tagMinAge: null, minAge: null },
    ];
    const base = fixtureTaggedCandidates.filter((c) => !c.genres.some((g) => ['horror', 'war', 'family'].includes(g)) && c.mood!.axes.intensity < 0.75).slice(0, changes.length);
    expect(base).toHaveLength(changes.length);
    const changed = base.map((c, i) => {
      const x = changes[i]!;
      const mood = { ...c.mood!, family: x.family ?? c.mood!.family, ageMin: x.tagMinAge === undefined ? c.mood!.ageMin : x.tagMinAge, known: x.known ?? c.mood!.known };
      if (x.intensity != null) mood.axes = { ...mood.axes, intensity: (x.intensity - 1) / 4 };
      return { ...c, minAge: x.minAge === undefined ? c.minAge : x.minAge, mood };
    });
    const all = fixtureTaggedCandidates.map((c) => changed.find((x) => x.id === c.id) ?? c);
    for (const [name, req] of rules) {
      const filters = buildFilters(req);
      const expected = fixtureTaggedCandidates.filter((c) => passesFilters(c, filters)).map((c) => c.id).sort();
      expect(expected.length, name).toBeGreaterThan(0);
      expect(await sqlIds(filters), name).toEqual(expected);
    }
    const saved = {
      films: await tagged.db.select({ id: film.id, minAge: film.minAge }).from(film).where(inArray(film.id, ids(base))),
      moods: await tagged.db.select().from(filmMood).where(inArray(filmMood.filmId, ids(base))),
    };
    try {
      for (const [i, c] of base.entries()) {
        const x = changes[i]!;
        if (x.minAge !== undefined) await tagged.db.update(film).set({ minAge: x.minAge }).where(eq(film.id, c.id));
        await tagged.db
          .update(filmMood)
          .set({ known: x.known, family: x.family, tagMinAge: x.tagMinAge, ...(x.intensity != null && { intensity: x.intensity }) })
          .where(eq(filmMood.filmId, c.id));
      }
      for (const [name, req] of rules) {
        const filters = buildFilters(req);
        expect(await sqlIds(filters), `${name}, changed rows`).toEqual(all.filter((c) => passesFilters(c, filters)).map((c) => c.id).sort());
      }
    } finally {
      for (const r of saved.films) await tagged.db.update(film).set({ minAge: r.minAge }).where(eq(film.id, r.id));
      for (const r of saved.moods) await tagged.db.update(filmMood).set(r).where(eq(filmMood.filmId, r.filmId));
    }
  });

  it('reads `untaggedBefore` in SQL as the engine does, for each kind of date', async () => {
    const id = byTitle('Perfect Days');
    const base = fixtureTaggedCandidates.find((c) => c.id === id)!;
    const dates = ['2022-05-31', '2022-06-01', '2031-03-01', '2022-01-01', '2021-01-01', null] as const;
    const [savedFilm] = await tagged.db.select({ releaseDate: film.releaseDate, year: film.year }).from(film).where(eq(film.id, id));
    const [savedMood] = await tagged.db.select().from(filmMood).where(eq(filmMood.filmId, id));
    const shown: boolean[] = [];
    try {
      for (const isTagged of [false, true]) {
        const tags = isTagged ? { family: false, tagMinAge: 8 } : { family: null, tagMinAge: null };
        await tagged.db.update(filmMood).set(tags).where(eq(filmMood.filmId, id));
        const mood = { ...base.mood!, family: tags.family, ageMin: tags.tagMinAge };
        for (const releaseDate of dates) {
          for (const year of [2014, 2022, null]) {
            await tagged.db.update(film).set({ releaseDate, year }).where(eq(film.id, id));
            const filters: Filters = { ...buildFilters(input({}, { suitability: { ...NO_RULE, teenAge: 17, untaggedBefore: '2022-06-01' } })), onlyIds: new Set([id]) };
            const inSql = (await sqlIds(filters)).length === 1;
            expect(inSql, JSON.stringify({ isTagged, releaseDate, year })).toBe(passesFilters({ ...base, releaseDate, year, tagged: isTagged, mood }, filters));
            shown.push(inSql);
          }
        }
      }
      expect(shown.slice(0, 18).filter(Boolean)).toHaveLength(7);
      expect(shown.slice(18).every(Boolean)).toBe(true);
    } finally {
      await tagged.db.update(film).set(savedFilm!).where(eq(film.id, id));
      await tagged.db.update(filmMood).set(savedMood!).where(eq(filmMood.filmId, id));
    }
  });

  it('hides a fresh-lane film without tags from kids and minors, and a film with a higher tag age from minors, on every mix of lane, family, tag age and rating', async () => {
    const id = byTitle('Perfect Days');
    const base = fixtureTaggedCandidates.find((c) => c.id === id)!;
    const cells = ([null, 'fresh'] as const).flatMap((lane) =>
      [null, false, true].flatMap((family) => [null, 6, 12, 16, 18].flatMap((ageMin) => [null, 0, 8, 13, 17].map((minAge) => ({ lane, family, ageMin, minAge })))),
    );
    const cases: Array<[string, RecommendInput, boolean]> = [
      ...rules.map(([name, req]): [string, RecommendInput, boolean] => [name, req, true]),
      ...[13, 15, 16, 17].map((age): [string, RecommendInput, boolean] => [`a viewer of ${age}`, input({}, { viewer: { birthYear: 2025 - age, refYear: 2026 } }), true]),
      ['a teen band', input({}, { suitability: { ...NO_RULE, teenAge: 16 } }), true],
      ['a viewer of 18', input({}, { viewer: { birthYear: 2007, refYear: 2026 } }), false],
      ['no year of birth', input(), false],
    ];
    const [savedFilm] = await tagged.db.select({ genreBuckets: film.genreBuckets, minAge: film.minAge, lane: film.lane }).from(film).where(eq(film.id, id));
    const [savedMood] = await tagged.db.select().from(filmMood).where(eq(filmMood.filmId, id));
    const admitted = new Map(cases.map(([name]) => [name, 0]));
    try {
      for (const { lane, family, ageMin, minAge } of cells) {
        await tagged.db.update(film).set({ genreBuckets: ['family'], minAge, lane }).where(eq(film.id, id));
        await tagged.db.update(filmMood).set({ tone: 2, intensity: 2, family, tagMinAge: ageMin, known: true }).where(eq(filmMood.filmId, id));
        const isTagged = family != null && ageMin != null;
        const mood = { ...base.mood!, axes: { ...base.mood!.axes, tone: 0.25, intensity: 0.25 }, family, ageMin, known: true };
        const c = { ...base, genres: ['family'], minAge, lane, tagged: isTagged, mood };
        for (const [name, req, guarded] of cases) {
          const filters: Filters = { ...buildFilters(req), onlyIds: new Set([id]) };
          const cell = `${name}: ${JSON.stringify({ lane, family, ageMin, minAge })}`;
          const shown = (await sqlIds(filters)).length === 1;
          expect(shown, cell).toBe(passesFilters(c, filters));
          if (guarded && lane === 'fresh' && !isTagged) expect(shown, cell).toBe(false);
          if (ageMin != null && ageMin > (filters.childAge ?? filters.teenAge ?? Infinity)) expect(shown, cell).toBe(false);
          if (shown) admitted.set(name, admitted.get(name)! + 1);
        }
      }
      for (const [name, , guarded] of cases) {
        if (guarded) expect(admitted.get(name), name).toBeGreaterThan(0);
        else expect(admitted.get(name), name).toBe(cells.length);
      }
    } finally {
      await tagged.db.update(film).set(savedFilm!).where(eq(film.id, id));
      await tagged.db.update(filmMood).set(savedMood!).where(eq(filmMood.filmId, id));
    }
  });
});

describe('the similarity scale cache', () => {
  const ref = (title: string, film = true) => ({ vector: fixtureVector(byTitle(title)), film });
  /** A measure that counts its calls and the references it was asked for. */
  const counted = () => {
    const calls: number[] = [];
    const measure = async (refs: ScaleRef[]) => {
      calls.push(refs.length);
      return pg.similarityScales(refs);
    };
    return { calls, measure };
  };

  it('gives the same scales cold and warm, and a warm lookup measures nothing', async () => {
    const refs = [ref('Arrival'), ref('Arrival', false), ref('Sicario')];
    const cache = createScaleCache();
    const cached = createPgSource(h.db, cache);
    const plain = await pg.similarityScales(refs);
    expect(await cached.similarityScales(refs)).toEqual(plain);
    expect(cache.size).toBe(3);
    const { calls, measure } = counted();
    expect(await cache.scales(h.db, refs, measure)).toEqual(plain);
    expect(calls).toEqual([]);
  });

  it('measures only the misses, once each, and keeps the input order', async () => {
    const cache = createScaleCache();
    await cache.scales(h.db, [ref('Arrival'), ref('Dune')], pg.similarityScales);
    const { calls, measure } = counted();
    const refs = [ref('Prisoners'), ref('Dune'), ref('Prisoners'), ref('Prisoners', false), ref('Arrival')];
    expect(await cache.scales(h.db, refs, measure)).toEqual(await pg.similarityScales(refs));
    expect(calls).toEqual([2]);
  });

  it('keys a vector by its bytes: the same film read again hits, a re-embedded film misses', async () => {
    const cache = createScaleCache();
    const [arrivalFilm] = await pg.films([byTitle('Arrival')]);
    await cache.scales(h.db, [ref('Arrival')], pg.similarityScales);
    const { calls, measure } = counted();
    await cache.scales(h.db, [{ vector: arrivalFilm!.embedding, film: true }], measure);
    expect(calls).toEqual([]);
    const moved = Float32Array.from(arrivalFilm!.embedding, (x, i) => (i === 0 ? x + 1e-3 : x));
    expect(scaleKey({ vector: moved, film: true })).not.toBe(scaleKey(ref('Arrival')));
    expect(scaleKey(ref('Arrival', false))).not.toBe(scaleKey(ref('Arrival')));
  });

  it('drops every entry when a film is re-embedded or removed, so warm scales equal cold ones', async () => {
    const cache = createScaleCache();
    const cached = createPgSource(h.db, cache);
    const refs = [ref('Arrival'), ref('Arrival', false), ref('Prisoners')];
    const before = await cached.similarityScales(refs);
    const id = byTitle('Sicario');
    const stored = (await h.db.execute<{ v: string }>(sql`select embedding::text as v from film_embedding where film_id = ${id}`)).rows[0]!.v;
    try {
      // Re-embedded: the row changes, the row count does not.
      await h.db.execute(sql`update film_embedding set embedding = ${vectorLiteral(fixtureVector(byTitle('Arrival')))}::vector where film_id = ${id}`);
      const reembedded = await cached.similarityScales(refs);
      expect(reembedded).toEqual(await pg.similarityScales(refs));
      expect(reembedded).not.toEqual(before);
      await h.db.execute(sql`update film_embedding set embedding = ${stored}::vector where film_id = ${id}`);
      expect(await cached.similarityScales(refs)).toEqual(before);
    } finally {
      await h.db.execute(sql`update film_embedding set embedding = ${stored}::vector where film_id = ${id}`);
    }
    // Removed: the row count drops.
    const row = (await h.db.execute<{ model: string; text_hash: string }>(sql`select model, text_hash from film_embedding where film_id = ${id}`)).rows[0]!;
    await h.db.execute(sql`delete from film_embedding where film_id = ${id}`);
    try {
      const removed = await cached.similarityScales(refs);
      expect(removed).toEqual(await pg.similarityScales(refs));
      expect(removed).not.toEqual(before);
    } finally {
      await h.db.execute(sql`insert into film_embedding (film_id, model, embedding, text_hash) values (${id}, ${row.model}, ${stored}::vector, ${row.text_hash})`);
    }
    expect(await cached.similarityScales(refs)).toEqual(before);
  });

  it('keeps films only when asked to: any other vector is measured on every call', async () => {
    const cache = createScaleCache(undefined, { filmsOnly: true });
    const refs = [ref('Arrival'), ref('Arrival', false)];
    const { calls, measure } = counted();
    expect(await cache.scales(h.db, refs, measure)).toEqual(await pg.similarityScales(refs));
    expect(await cache.scales(h.db, refs, measure)).toEqual(await pg.similarityScales(refs));
    expect(calls).toEqual([2, 1]);
    expect(cache.size).toBe(1);
  });

  it('keeps at most its bound, dropping the least recently used, and still answers every reference', async () => {
    expect(SCALE_CACHE_MAX_ENTRIES).toBeGreaterThan(2 * 12_000);
    const cache = createScaleCache(2);
    const [arrivalRef, duneRef, prisonersRef] = [ref('Arrival'), ref('Dune'), ref('Prisoners')];
    const all = [arrivalRef, duneRef, prisonersRef];
    // One lookup with more misses than the bound answers them all, in order, and keeps the last two.
    expect(await cache.scales(h.db, all, pg.similarityScales)).toEqual(await pg.similarityScales(all));
    expect(cache.size).toBe(2);
    const { calls, measure } = counted();
    await cache.scales(h.db, [duneRef], measure);
    expect(calls).toEqual([]);
    // Arrival was dropped; measuring it again drops Prisoners, the least recently used, not Dune.
    expect(await cache.scales(h.db, [arrivalRef], measure)).toEqual(await pg.similarityScales([arrivalRef]));
    expect(calls).toEqual([1]);
    await cache.scales(h.db, [duneRef, arrivalRef], measure);
    expect(calls).toEqual([1]);
    expect(cache.size).toBe(2);
  });

  it('drops every entry when only the sum of row versions changes (an update committed out of order)', async () => {
    let stampRow = { n: 2, v: '101', s: '201' };
    const fakeDb = { execute: async () => ({ rows: [stampRow] }) } as unknown as DbHandle['db'];
    const cache = createScaleCache();
    const { calls, measure } = counted();
    await cache.scales(fakeDb, [ref('Arrival')], measure);
    await cache.scales(fakeDb, [ref('Arrival')], measure);
    expect(calls).toEqual([1]);
    // An older transaction re-embedded a row: the count and the newest version stay, the sum moves.
    stampRow = { n: 2, v: '101', s: '200' };
    await cache.scales(fakeDb, [ref('Arrival')], measure);
    expect(calls).toEqual([1, 1]);
  });
});

/** Embeds every text to the same unit vector: enough for the rules, which never read it. */
const stubEmbedder: Embedder = {
  model: 'stub',
  dim: EMBEDDING_DIM,
  async embed(texts) {
    return texts.map(() => {
      const v = new Float32Array(EMBEDDING_DIM);
      v[0] = 1;
      return v;
    });
  },
};

describe('free-text parser', () => {
  let names: Promise<TextNames> | undefined;
  const parse = async (t: string) => parseText(t, { embedder: stubEmbedder, names: await (names ??= loadTextNames(h.db)) });

  it('extracts runtime, company and seed from "under 90 minutes with kids like Paddington"', async () => {
    const r = await parse('under 90 minutes with kids like Paddington');
    expect(r).toEqual({ request: { maxRuntimeMin: 89, company: 'kids', seed: { filmId: byTitle('Paddington 2'), modifiers: [] }, namesTopic: true }, rest: '', conditions: [{ id: 'minutes:89', kind: 'minutes', max: 89 }] });
  });

  it('marks text that names a topic; mood, feel and constraint words name none', async () => {
    for (const text of ['something cozy under 100 minutes', 'slow and dark', 'make me think', "I'm in the mood for something tense", 'a feel-good movie for the family', 'hidden gems, short']) {
      expect(namesTopic(text), text).toBe(false);
      expect((await parse(text)).request.namesTopic, text).toBeUndefined();
    }
    for (const text of ['a black-and-white film noir', 'a classic courtroom drama', 'like Arrival', 'something from the 80s', 'a Kubrick film', 'an action film', 'a documentary', 'a film about a lighthouse keeper']) {
      expect(namesTopic(text), text).toBe(true);
      expect((await parse(text)).request.namesTopic, text).toBe(true);
    }
  });

  it('reads hours, "short", couples and seed modifiers', async () => {
    expect(await parse('a dark thriller less than 2 hours')).toMatchObject({ request: { maxRuntimeMin: 119 }, rest: 'a dark thriller' });
    expect((await parse('something short for two')).request).toMatchObject({ maxRuntimeMin: 100, company: 'couple' });
    expect((await parse('watching alone tonight')).request).toMatchObject({ company: 'solo' });
    const r = await parse('like Arrival but darker and faster');
    expect(r.request.seed).toEqual({ filmId: arrival(), modifiers: ['darker', 'faster'] });
    expect(r.rest).toBe('');
  });

  it('leaves no free text and no text vector when a seed request has nothing else to say', async () => {
    for (const text of ['like Arrival but lighter', 'like Arrival, but a bit lighter and shorter', 'something similar to Arrival only newer', 'lighter, like Arrival']) {
      const r = await parse(text);
      expect(r.request.seed?.filmId, text).toBe(arrival());
      expect(r.rest, text).toBe('');
      expect(r.request.queryVector, text).toBeUndefined();
      expect(r.request.axisTarget, text).toBeUndefined();
    }
    expect((await parse('like Arrival but a bit lighter and shorter')).request.seed!.modifiers).toEqual(['lighter', 'shorter']);
    expect((await parse('similar to Arrival but newer')).request.seed!.modifiers).toEqual(['newer']);
  });

  it('keeps the words of a seed request that do ask for something', async () => {
    const r = await parse('like Arrival but lighter and set in space');
    expect(r.request.seed).toEqual({ filmId: arrival(), modifiers: ['lighter'] });
    expect(r.rest).toBe('set in space');
    expect(r.request.queryVector).toBeDefined();
    expect(r.request.genres).toEqual(['science_fiction']);
  });

  it('keeps modifier words in the text when no seed is found', async () => {
    const r = await parse('something lighter tonight');
    expect(r.request.seed).toBeUndefined();
    expect(r.rest).toBe('something lighter tonight');
  });

  it('maps common feel words onto the axes', () => {
    expect(wordAxes('gritty war movie')).toEqual({ tone: 1 });
    expect(wordAxes('a slow, sad film that makes me think')).toEqual({ tone: 0.75, intensity: 1, pace: 0, complexity: 1 });
    expect(wordAxes('something funny and for a tired evening')).toEqual({ intensity: 0, complexity: 0 });
    expect(wordAxes('a dark, slow, complex film')).toEqual({ tone: 1, pace: 0, complexity: 1 });
    expect(wordAxes('a heist film with a clever twist')).toEqual({ complexity: 1 });
    expect(wordAxes('a slow-burn psychological horror')).toEqual({ pace: 0.25 });
    expect(wordAxes('a film about a lighthouse keeper')).toBeNull();
  });

  it('reads the phrases of a real session: genre, runtime and feel together', async () => {
    const war = (await parse('gritty war movie')).request;
    expect(war).toMatchObject({ genres: ['war'], axisTarget: { tone: 1 } });
    expect(war.axisTarget!.pace).toBeUndefined();
    const funny = (await parse('something funny and short for a tired evening')).request;
    expect(funny).toMatchObject({ genres: ['comedy'], maxRuntimeMin: 100, axisTarget: { intensity: 0, complexity: 0 } });
    const sad = (await parse('a slow, sad film that makes me think')).request;
    expect(sad.axisTarget).toEqual({ tone: 0.75, intensity: 1, pace: 0, complexity: 1 });
    expect(sad.genres).toBeUndefined();
    expect((await parse('a courtroom drama')).request).toMatchObject({ genres: ['drama'] });
    expect((await parse('a courtroom drama')).request.axisTarget).toBeUndefined();
  });

  it('lets documentaries in only when the text asks for one', async () => {
    expect((await parse('a music documentary')).request.includeDocumentaries).toBe(true);
    expect((await parse('a music film')).request.includeDocumentaries).toBeUndefined();
    expect((await parse('a lesser-known thriller')).request.lesserKnown).toBe(true);
    expect((await parse('an underrated hidden gem')).request.lesserKnown).toBe(true);
  });

  it('turns genre and topic words into a genre filter, and keeps only a mood that stands for them', async () => {
    expect((await parse('a gripping courtroom drama')).request.genres).toEqual(['drama']);
    expect((await parse('a funny film about a road trip')).request.genres).toEqual(['comedy', 'adventure']);
    expect((await parse('something set in space')).request.genres).toEqual(['science_fiction']);
    const doc = (await parse('a music documentary')).request;
    expect(doc).toMatchObject({ genres: ['music'], includeDocumentaries: true });
    for (const t of ['a feel-good sports film', 'a music documentary', 'a war film about soldiers', 'a gripping courtroom drama']) {
      const r = (await parse(t)).request;
      if (r.moodId) expect(MOOD_GENRES[r.moodId].some((g) => r.genres!.includes(g))).toBe(true);
    }
    expect((await parse('a dark, slow, complex film')).request.genres).toBeUndefined();
  });

  it('keeps an unknown title in the text and embeds the rest', async () => {
    const r = await parse('I would like a quiet film about the sea');
    expect(r.request.seed).toBeUndefined();
    expect(r.request.queryVector?.length).toBe(EMBEDDING_DIM);
  });

  it('reads the genre themes a text names, without changing its genre filter', async () => {
    const cases: Array<[string, string[], string[] | undefined]> = [
      ['an animated film', ['animation'], undefined],
      ['an action film set in space', ['action', 'science_fiction'], ['science_fiction']],
      ['something funny', ['comedy'], ['comedy']],
      ['something cozy under 100 minutes', [], undefined],
    ];
    for (const [text, named, genres] of cases) {
      expect(namedGenres(text), text).toEqual(named);
      const { request } = await parse(text);
      expect(request.namedGenres, text).toEqual(named.length ? named : undefined);
      expect(request.genres, text).toEqual(genres);
    }
    expect(nothingRead((await parse('an action film')).request)).toBe(true);
  });

  it('tells text it read nothing from, and finds whether the catalog knows any of its words', async () => {
    expect(nothingRead((await parse('xqzvbn flurpgrock')).request)).toBe(true);
    expect(nothingRead((await parse('xqzvbn under 90 minutes')).request)).toBe(false);
    expect(nothingRead((await parse('something sad')).request)).toBe(false);
    expect(contentWords('A film about the Bear')).toEqual(['about', 'bear']);
    expect(await catalogKnowsAWord(h.db, ['xqzvbn', 'flurpgrock'])).toBe(false);
    expect(await catalogKnowsAWord(h.db, ['xqzvbn', 'bear'])).toBe(true);
    expect(await catalogKnowsAWord(h.db, ["'); drop table film; --"])).toBe(false);
    // A word with an accented letter is one word, matched whole in the film texts.
    expect(contentWords('Kátia and Amélie')).toEqual(['kátia', 'and', 'amélie']);
    expect(await catalogKnowsAWord(h.db, ['kátia'])).toBe(true);
  });
});

describe('taste profile', () => {
  it('weights love 1, seen 8+ 0.8, watchlist 0.3, dislike -0.5, latest reaction wins', () => {
    const [a, b, c, d, e] = fixtureCandidates.map((x) => x.id);
    const vectors = new Map(fixtureCandidates.map((x) => [x.id, x.embedding]));
    const p = buildProfile(
      [
        { filmId: a!, kind: 'love' },
        { filmId: b!, kind: 'seen', rating: 9 },
        { filmId: c!, kind: 'watchlist' },
        { filmId: d!, kind: 'love' },
        { filmId: d!, kind: 'dislike' },
        { filmId: e!, kind: 'seen', rating: 5 },
        { filmId: e!, kind: 'not_this' },
      ],
      vectors,
    );
    const expected = new Float32Array(EMBEDDING_DIM);
    for (const [id, w] of [[a!, 1], [b!, 0.8], [c!, 0.3], [d!, -0.5]] as const) vectors.get(id)!.forEach((v, i) => (expected[i]! += w * v));
    const norm = Math.hypot(...expected);
    p.taste!.forEach((v, i) => expect(v).toBeCloseTo(expected[i]! / norm, 5));
    expect(p.ratedCount).toBe(4);
    expect([...p.likedIds].sort()).toEqual([a!, b!].sort());
    expect([...p.excludeIds].sort()).toEqual([b!, d!].sort());
    expect([...p.notThisIds]).toEqual([e!]);
    expect(buildProfile([{ filmId: a!, kind: 'hide' }], vectors).taste).toBeNull();
  });

  it('loads a stored profile without writing to it', async () => {
    const [{ id }] = await h.db.insert(profile).values({}).returning({ id: profile.id }) as [{ id: string }];
    await h.db.insert(reaction).values([
      { profileId: id, filmId: arrival(), kind: 'love' },
      { profileId: id, filmId: byTitle('Primer'), kind: 'seen', rating: 6 },
    ]);
    const p = await loadProfile(h.db, id);
    expect(p.ratedCount).toBe(1);
    expect([...p.likedIds]).toEqual([arrival()]);
    expect([...p.excludeIds]).toEqual([byTitle('Primer')]);
    p.taste!.forEach((v, i) => expect(v).toBeCloseTo(fixtureVector(arrival())[i]!, 5));
  });
});
