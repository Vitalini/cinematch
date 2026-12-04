import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openDb } from '../../../db/client.ts';
import { decodeVector, loadFixture, readFixture, readFixtureEmbeddings } from '../../../db/load-fixture.ts';
import { filmMood } from '../../../db/schema.ts';
import { EMBEDDING_DIM, QUERY_PREFIX, type Embedder } from '../../embed/model.ts';
import { STEPS } from '../../setup.ts';
import { applyTags, parseTagFile, readTagFile, tagRowSchema, type TagRow } from '../tagfile.ts';
import { tagCatalog } from '../zero-shot.ts';

const row = (id: string, extra: Partial<TagRow> = {}): TagRow => ({
  id,
  t: 1,
  p: 4,
  i: 2,
  c: 2,
  m: [
    ['feel_good', 0.9],
    ['funny', 0.85],
  ],
  fam: 1,
  age: 5,
  known: 1,
  in: 'p250',
  model: 'tagger-1',
  rubric: '0123456789ab',
  date: '2026-12-06',
  ...extra,
});
const line = (r: object) => JSON.stringify(r);

describe('tag rows', () => {
  it('accepts a row of numbers and ids', () => {
    expect(parseTagFile(line(row('Q171048')))).toEqual([row('Q171048')]);
  });

  it('rejects a bad axis, an unknown mood, fit 0.55, age 19, free text and a duplicate id', () => {
    expect(() => parseTagFile(line({ ...row('Q1'), t: 6 }))).toThrow(/:1: t /);
    expect(() => parseTagFile(line({ ...row('Q1'), m: [['sleepy', 0.9]] }))).toThrow(/m\.0\.0/);
    expect(() => parseTagFile(line({ ...row('Q1'), m: [['cozy', 0.55]] }))).toThrow(/m\.0\.1/);
    expect(() => parseTagFile(line({ ...row('Q1'), age: 19 }))).toThrow(/age/);
    expect(() => parseTagFile(line({ ...row('Q1'), note: 'a warm film' }))).toThrow(/Unrecognized key/);
    expect(() => parseTagFile(line({ ...row('Q1'), model: 'a warm film about a bear' }))).toThrow(/model/);
    expect(() => parseTagFile([line(row('Q1')), line(row('Q1'))].join('\n'))).toThrow(/:2: Q1 appears twice/);
    expect(tagRowSchema.safeParse({ ...row('Q1'), m: [['cozy', 0.8], ['funny', 0.9]] }).success).toBe(false);
    expect(tagRowSchema.safeParse({ ...row('Q1'), m: [['cozy', 0.805]] }).success).toBe(false);
  });

  it('reads no file as null', () => {
    expect(readTagFile('/nonexistent/film-tags.jsonl')).toBeNull();
  });
});

describe('applying the tag file', () => {
  const promptEmbedder: Embedder = {
    model: 'fixture',
    dim: EMBEDDING_DIM,
    async embed(texts) {
      const prompts = readFixtureEmbeddings()!.prompts;
      return texts.map((t) => decodeVector(prompts[t.slice(QUERY_PREFIX.length)]!));
    },
  };

  it('writes only catalogue films, keeps zero-shot rows without a row, and survives a zero-shot rerun', async () => {
    const h = await openDb('memory:');
    try {
      await loadFixture(h.db);
      await tagCatalog(h.db, promptEmbedder);
      const [tagged, untouched] = readFixture().map((f) => f.id);
      const rows = async () => Object.fromEntries((await h.db.select().from(filmMood)).map((r) => [r.filmId, r]));
      const before = await rows();

      const r = await applyTags(h.db, [row(tagged!, { i: 5, fam: 1, age: 6 }), row('Q999999999')]);
      expect(r).toEqual({ applied: 1, withoutRow: readFixture().length - 1, notInCatalog: 1 });
      const after = await rows();
      expect(after[tagged!]).toMatchObject({ tone: 1, pace: 4, intensity: 5, complexity: 2, family: true, tagMinAge: 6, known: true, familyOk: true, method: 'tags', methodVersion: 'tags-0123456789ab', textHash: before[tagged!]!.textHash });
      expect(after[tagged!]!.moods).toEqual([
        { id: 'feel_good', fit: 0.9 },
        { id: 'funny', fit: 0.85 },
      ]);
      expect(after[untouched!]).toEqual(before[untouched!]);
      expect(after['Q999999999']).toBeUndefined();

      await tagCatalog(h.db, promptEmbedder);
      expect((await rows())[tagged!]).toMatchObject({ method: 'tags', intensity: 5 });
      await tagCatalog(h.db, promptEmbedder, { overwriteTags: true });
      expect((await rows())[tagged!]).toMatchObject({ method: 'zero_shot', family: null, tagMinAge: null, known: null });
    } finally {
      await h.close();
    }
  }, 60_000);

  it('marks a tagged film family_ok only when made for families and at most 8', async () => {
    const h = await openDb('memory:');
    try {
      await loadFixture(h.db);
      await tagCatalog(h.db, promptEmbedder);
      const [a, b] = readFixture().map((f) => f.id);
      await applyTags(h.db, [row(a!, { fam: 1, age: 10 }), row(b!, { fam: 0, age: 0 })]);
      const ok = async (id: string) => (await h.db.select().from(filmMood).where(eq(filmMood.filmId, id)))[0]!.familyOk;
      expect(await ok(a!)).toBe(false);
      expect(await ok(b!)).toBe(false);
    } finally {
      await h.close();
    }
  }, 60_000);

  it('leaves the build unchanged with --no-tags', async () => {
    const h = await openDb('memory:');
    try {
      await loadFixture(h.db);
      await tagCatalog(h.db, promptEmbedder);
      const before = await h.db.select().from(filmMood);
      const step = STEPS.find((s) => s.name === 'tags')!;
      const summary = await step.run({ db: h.db, target: 1, log: () => {}, overwriteHaiku: false, overwriteTags: false, noTags: true, prune: false, untaggedOnly: false });
      expect(summary).toMatch(/skipped/);
      expect(await h.db.select().from(filmMood)).toEqual(before);
    } finally {
      await h.close();
    }
  }, 60_000);
});
