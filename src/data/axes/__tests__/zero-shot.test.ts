import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openDb } from '../../../db/client.ts';
import { decodeVector, loadFixture, readFixture, readFixtureEmbeddings } from '../../../db/load-fixture.ts';
import { filmMood } from '../../../db/schema.ts';
import { EMBEDDING_DIM, QUERY_PREFIX, type Embedder } from '../../embed/model.ts';
import { AXES, MOODS } from '../../../engine/moods.ts';
import { genrePrior } from '../genre-priors.ts';
import { filmTagSchema } from '../schema.ts';
import { familyOk, percentiles, promptSet, promptTexts, quintiles, tagCatalog, tagFilms } from '../zero-shot.ts';

const films = readFixture();
const embeddings = readFixtureEmbeddings()!;
const tags = tagFilms(
  films.map((f) => ({ id: f.id, vector: decodeVector(embeddings.films[f.id]!.vector), buckets: f.genre_buckets, mpaRating: f.mpa_rating })),
  promptSet(new Map(Object.entries(embeddings.prompts).map(([t, v]) => [t, decodeVector(v)]))),
);

describe('zero-shot tagger on the fixture catalog', () => {
  it('has a committed vector for every prompt and every fixture film', () => {
    expect(Object.keys(embeddings.prompts).sort()).toEqual(promptTexts().sort());
    expect(films.every((f) => embeddings.films[f.id])).toBe(true);
    expect(MOODS).toHaveLength(12);
  });

  it('puts at least 75% of axis values within 1 of the expected value', () => {
    let within = 0;
    tags.forEach((t, i) => AXES.forEach((a) => (within += Math.abs(t.axes[a] - films[i]!.axes_expected[a]) <= 1 ? 1 : 0)));
    expect(within / (tags.length * AXES.length)).toBeGreaterThanOrEqual(0.75);
  });

  it('gives at least 60% of films a top mood from their expected moods', () => {
    const hits = tags.filter((t, i) => t.moods[0] && films[i]!.moods_expected.includes(t.moods[0].id)).length;
    expect(hits / tags.length).toBeGreaterThanOrEqual(0.6);
  });

  it('rates horror films darker than family films', () => {
    const meanTone = (bucket: string) => {
      const sel = tags.filter((_, i) => films[i]!.genre_buckets.includes(bucket));
      return sel.reduce((s, t) => s + t.axes.tone, 0) / sel.length;
    };
    expect(meanTone('horror')).toBeGreaterThan(meanTone('family'));
  });

  it('writes the shared tag shape with at most 3 moods of fit >= 0.6, best first', () => {
    for (const t of tags) {
      filmTagSchema.parse(t);
      expect(t.moods.every((m) => m.fit >= 0.6)).toBe(true);
      expect(t.moods.map((m) => m.fit)).toEqual([...t.moods.map((m) => m.fit)].sort((a, b) => b - a));
    }
  });
});

describe('tagger parts', () => {
  it('ranks ties together and cuts quintiles', () => {
    expect(percentiles([3, 1, 2, 2])).toEqual([1, 0, 0.5, 0.5]);
    expect(quintiles([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it('averages genre priors over known buckets', () => {
    expect(genrePrior(['horror', 'comedy']).tone).toBeCloseTo(0.1);
    expect(genrePrior(['unknown'])).toEqual({ tone: 0, pace: 0, intensity: 0, complexity: 0 });
  });

  it('marks family films and excludes horror, war and dark or heavy films', () => {
    const light = { tone: 1, pace: 3, intensity: 2, complexity: 2 };
    expect(familyOk({ buckets: ['comedy'], mpaRating: 'PG' }, light)).toBe(true);
    expect(familyOk({ buckets: ['animation'], mpaRating: null }, light)).toBe(true);
    expect(familyOk({ buckets: ['comedy'], mpaRating: 'PG-13' }, light)).toBe(false);
    expect(familyOk({ buckets: ['family', 'war'], mpaRating: 'G' }, light)).toBe(false);
    expect(familyOk({ buckets: ['family'], mpaRating: 'G' }, { ...light, intensity: 4 })).toBe(false);
  });
});

describe('the axes step', () => {
  /** Returns the committed prompt vectors, so the step runs without the model. */
  const promptEmbedder: Embedder = {
    model: 'fixture',
    dim: EMBEDDING_DIM,
    async embed(texts) {
      const prompts = readFixtureEmbeddings()!.prompts;
      return texts.map((t) => decodeVector(prompts[t.slice(QUERY_PREFIX.length)]!));
    },
  };

  it('keeps Haiku tags on a rerun unless asked to overwrite them', async () => {
    const h = await openDb('memory:');
    try {
      await loadFixture(h.db);
      await tagCatalog(h.db, promptEmbedder);
      const id = readFixture()[0]!.id;
      const haiku = { tone: 5, pace: 5, intensity: 5, complexity: 5, moods: [], familyOk: false, method: 'haiku' as const, methodVersion: 'haiku-test' };
      await h.db.update(filmMood).set(haiku).where(eq(filmMood.filmId, id));
      const row = async () => (await h.db.select().from(filmMood).where(eq(filmMood.filmId, id)))[0]!;

      expect((await tagCatalog(h.db, promptEmbedder)).keptHaiku).toBe(1);
      expect(await row()).toMatchObject(haiku);

      await tagCatalog(h.db, promptEmbedder, { overwriteHaiku: true });
      expect((await row()).method).toBe('zero_shot');
    } finally {
      await h.close();
    }
  }, 60_000);

  it('tags only films without tags when asked, and leaves tagged films as they are', async () => {
    const h = await openDb('memory:');
    try {
      await loadFixture(h.db);
      await tagCatalog(h.db, promptEmbedder);
      const [kept, fresh] = readFixture().map((f) => f.id);
      const marked = { tone: 5, pace: 5, intensity: 5, complexity: 5 };
      await h.db.update(filmMood).set(marked).where(eq(filmMood.filmId, kept!));
      await h.db.delete(filmMood).where(eq(filmMood.filmId, fresh!));
      const row = async (id: string) => (await h.db.select().from(filmMood).where(eq(filmMood.filmId, id)))[0];

      await tagCatalog(h.db, promptEmbedder, { untaggedOnly: true });
      expect(await row(kept!)).toMatchObject(marked);
      expect((await row(fresh!))?.method).toBe('zero_shot');
    } finally {
      await h.close();
    }
  }, 60_000);
});
