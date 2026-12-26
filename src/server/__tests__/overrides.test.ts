import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { film, titleOverride } from '../../db/schema.ts';
import { byTitle, fixtureVector, input } from '../../engine/__tests__/fixture-source.ts';
import { buildFilters } from '../../engine/filters.ts';
import { moodTarget } from '../../engine/score.ts';
import type { CandidateQuery, CandidateSource } from '../../engine/types.ts';
import { handleOnboardingGet, handleSearch, handleTitleSearch } from '../api.ts';
import { createMemoryBackedSource, createPgSource } from '../candidates.ts';
import { filmViews } from '../films.ts';
import { readOverride, resetOverride, writeOverride } from '../overrides.ts';
import { createRuntime } from '../runtime.ts';
import { seriesViews } from '../series.ts';

const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM).fill(0.01)) };

let h: DbHandle;
let pg: CandidateSource;
const PRISONERS = 'Q3404003'; // 153 minutes, thriller
const ARRIVAL = 'Q20382729';

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  pg = createPgSource(h.db);
}, 60_000);
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.db.delete(titleOverride);
});

const query = (overrides: Parameters<typeof input>[0] = {}): CandidateQuery => {
  const req = input(overrides);
  return { vector: fixtureVector(byTitle('Arrival')), target: req.request.moodId ? moodTarget(req.request.moodId) : null, moodId: req.request.moodId ?? null, filters: buildFilters(req), limit: 1000 };
};
const ids = (cs: Array<{ id: string }>) => cs.map((c) => c.id);
const runtime = () => createRuntime({ db: h.db, source: pg, cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stubEmbedder });
const get = (path: string) => new Request(`http://localhost/api/v1${path}`);

describe('the overrides layer', () => {
  it('leaves a hidden film out of picks, onboarding and both searches, but still resolves it by id', async () => {
    await writeOverride(h.db, 'film', ARRIVAL, { hidden: true });
    const rt = await runtime();
    expect(ids(await pg.candidates(query()))).not.toContain(ARRIVAL);
    const memory = await createMemoryBackedSource(h.db);
    expect(ids(await memory.candidates(query()))).not.toContain(ARRIVAL);
    const onboarding = await (await handleOnboardingGet(rt, get('/onboarding'))).json();
    expect(onboarding.films.map((f: { id: string }) => f.id)).not.toContain(ARRIVAL);
    const search = await (await handleTitleSearch(rt, get('/search?q=arrival'))).json();
    expect(search.results.map((r: { film?: { id: string } }) => r.film?.id)).not.toContain(ARRIVAL);
    const filmSearch = await (await handleSearch(rt, get('/films/search?q=arrival'))).json();
    expect(filmSearch.films.map((r: { id: string }) => r.id)).not.toContain(ARRIVAL);
    expect(ids(await pg.films([ARRIVAL]))).toEqual([ARRIVAL]);
    expect(ids(await memory.films([ARRIVAL]))).toEqual([ARRIVAL]);
  });

  it('lets a shortened film pass a runtime limit, in the cards too', async () => {
    expect(ids(await pg.candidates(query({ maxRuntimeMin: 90 })))).not.toContain(PRISONERS);
    await writeOverride(h.db, 'film', PRISONERS, { runtimeMin: 80 });
    expect(ids(await pg.candidates(query({ maxRuntimeMin: 90 })))).toContain(PRISONERS);
    const [view] = await filmViews(h.db, [PRISONERS]);
    expect(view!.runtimeMin).toBe(80);
  });

  it('replaces the genres, with the first one as the primary genre', async () => {
    await writeOverride(h.db, 'film', PRISONERS, { genreBuckets: ['comedy', 'romance'] });
    const [c] = await pg.films([PRISONERS]);
    expect(c!.genres).toEqual(['comedy', 'romance']);
    expect(c!.primaryGenre).toBe('comedy');
    expect((await filmViews(h.db, [PRISONERS]))[0]!.genres).toEqual(['comedy', 'romance']);
  });

  it('sets the kinds of the source aside with its genres', async () => {
    await h.db.update(film).set({ kindBuckets: ['romance'], leadKinds: ['horror'] }).where(eq(film.id, PRISONERS));
    expect((await pg.films([PRISONERS]))[0]!.kinds).toEqual(['romance', 'horror']);
    await writeOverride(h.db, 'film', PRISONERS, { genreBuckets: ['comedy'] });
    expect((await pg.films([PRISONERS]))[0]!.kinds).toEqual([]);
  });

  it('moves an axis and keeps the mood fits', async () => {
    const [before] = await pg.films([PRISONERS]);
    await writeOverride(h.db, 'film', PRISONERS, { tone: 5 });
    const [after] = await pg.films([PRISONERS]);
    expect(after!.mood!.axes.tone).toBe(1);
    expect(after!.mood!.axes.pace).toBe(before!.mood!.axes.pace);
    expect(after!.mood!.fits).toEqual(before!.mood!.fits);
  });

  it('resets one field and keeps the others; a row with nothing left is removed', async () => {
    await writeOverride(h.db, 'film', PRISONERS, { runtimeMin: 80, title: 'Captives' });
    await writeOverride(h.db, 'film', PRISONERS, { runtimeMin: null });
    const [view] = await filmViews(h.db, [PRISONERS]);
    expect(view).toMatchObject({ title: 'Captives', runtimeMin: 153 });
    expect(await writeOverride(h.db, 'film', PRISONERS, { title: null })).toBeNull();
    expect(await readOverride(h.db, 'film', PRISONERS)).toBeNull();
  });

  it('changes nothing for an override of an unknown id', async () => {
    const before = ids(await pg.candidates(query()));
    await writeOverride(h.db, 'film', 'Q999999999', { hidden: true, runtimeMin: 10 });
    expect(ids(await pg.candidates(query()))).toEqual(before);
  });

  it('applies series overrides to the series cards', async () => {
    const [raw] = await seriesViews(h.db, ['Q1079']);
    await writeOverride(h.db, 'series', 'Q1079', { title: 'Edited', year: 1999, runtimeMin: 33 });
    const [edited] = await seriesViews(h.db, ['Q1079']);
    expect(edited).toMatchObject({ title: 'Edited', startYear: 1999, episodeRuntimeMin: 33, runtimeEstimated: false });
    await resetOverride(h.db, 'series', 'Q1079');
    expect((await seriesViews(h.db, ['Q1079']))[0]).toEqual(raw);
  });
});

describe('pg and memory sources agree with overrides present', () => {
  const cases: Array<[string, Parameters<typeof input>[0]]> = [
    ['no filters', {}],
    ['runtime 100', { maxRuntimeMin: 100 }],
    ['kids, cozy', { company: 'kids', moodId: 'cozy' }],
    ['tense', { moodId: 'tense' }],
  ];
  for (const [name, req] of cases) {
    it(name, async () => {
      await writeOverride(h.db, 'film', PRISONERS, { runtimeMin: 95, tone: 5, genreBuckets: ['comedy'] });
      await writeOverride(h.db, 'film', ARRIVAL, { hidden: true });
      await writeOverride(h.db, 'film', byTitle('Speed'), { pace: 1, intensity: 1 });
      const memory = await createMemoryBackedSource(h.db);
      const q = query(req);
      expect(ids(await memory.candidates(q)).sort()).toEqual(ids(await pg.candidates(q)).sort());
      const sample = [PRISONERS, ARRIVAL, byTitle('Speed')];
      const byId = (cs: Array<{ id: string }>) => [...cs].sort((a, b) => a.id.localeCompare(b.id));
      expect(byId(await memory.films(sample))).toEqual(byId(await pg.films(sample)));
    });
  }
});
