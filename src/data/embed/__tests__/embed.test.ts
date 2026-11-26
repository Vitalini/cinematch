import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { decodeVector, fixtureText, readFixture, readFixtureEmbeddings } from '../../../db/load-fixture.ts';
import { film, filmEmbedding, filmText } from '../../../db/schema.ts';
import { textHash } from '../../wikipedia/text.ts';
import { embedFilms, embedReport } from '../embed.ts';
import { EMBEDDING_DIM, fitTokens, getEmbedder, MAX_TOKENS, modelCached, type Embedder } from '../model.ts';

/** A deterministic stand-in: a unit vector derived from the text length. Counts its calls. */
function stubEmbedder(): Embedder & { texts: string[] } {
  const texts: string[] = [];
  return {
    model: 'stub',
    dim: EMBEDDING_DIM,
    texts,
    async embed(batch) {
      texts.push(...batch);
      return batch.map((t) => {
        const v = new Float32Array(EMBEDDING_DIM);
        v[t.length % EMBEDDING_DIM] = 1;
        return v;
      });
    },
  };
}

let h: DbHandle;
beforeEach(async () => {
  h = await openDb('memory:');
  const ids = Array.from({ length: 40 }, (_, i) => `Q${i + 1}`);
  await h.db.insert(film).values(ids.map((id) => ({ id, title: id })));
  await h.db.insert(filmText).values(ids.map((id) => ({ filmId: id, textEn: `text of ${id}`, textQuality: 'thin' as const, textHash: textHash(`text of ${id}`) })));
});
afterEach(async () => {
  await h.close();
});

describe('embed step', () => {
  it('embeds every text once and resumes by text hash', async () => {
    const e = stubEmbedder();
    expect((await embedFilms(h.db, e)).embedded).toBe(40);
    expect((await embedReport(h.db)).lines[0]).toBe('embedded = films with text: OK (40/40, dim 768)');

    expect((await embedFilms(h.db, e)).embedded).toBe(0);
    await h.db.update(filmText).set({ textEn: 'changed', textHash: textHash('changed') }).where(eq(filmText.filmId, 'Q7'));
    expect((await embedReport(h.db)).ok).toBe(false);
    const r = await embedFilms(h.db, e);
    expect(r).toMatchObject({ embedded: 1, skipped: 39 });
    expect(e.texts.at(-1)).toBe('changed');
    const [row] = await h.db.select().from(filmEmbedding).where(eq(filmEmbedding.filmId, 'Q7'));
    expect(row!.textHash).toBe(textHash('changed'));
  });
});

/** These run only when the model is already cached; they never download it. */
describe.skipIf(!modelCached())('local model', () => {
  it('returns unit vectors, the same vector for the same text, and matches the fixture vectors', { timeout: 120_000 }, async () => {
    const e = await getEmbedder();
    const [a, b] = await e.embed(['A quiet film about a bear.', 'A quiet film about a bear.']);
    expect(a).toHaveLength(EMBEDDING_DIM);
    expect(Math.abs(Math.hypot(...a!) - 1)).toBeLessThan(1e-4);
    expect(Array.from(b!)).toEqual(Array.from(a!));

    const fixture = readFixtureEmbeddings()!;
    const films = readFixture().slice(0, 4);
    const fresh = await e.embed(films.map(fixtureText));
    films.forEach((f, i) => {
      const stored = decodeVector(fixture.films[f.id]!.vector);
      expect(fixture.films[f.id]!.text_hash).toBe(textHash(fixtureText(f)));
      expect(Math.max(...Array.from(stored, (v, j) => Math.abs(v - fresh[i]![j]!)))).toBeLessThan(1e-5);
    });
  });
});

describe('fitTokens', () => {
  // One token per word, wrapped in [CLS] (0) and [SEP] (1), as the BGE tokenizer does.
  const vocab: string[] = [];
  const encode = (t: string) => [0, ...t.split(' ').filter(Boolean).map((w) => (vocab.includes(w) ? vocab.indexOf(w) : vocab.push(w) - 1) + 2), 1];
  const decode = (ids: number[]) => ids.map((i) => vocab[i - 2]).join(' ');

  it('keeps a text that fits and cuts a longer one to the token limit with room for [SEP]', () => {
    const short = 'a short plot';
    expect(fitTokens(short, encode, decode)).toBe(short);
    const long = Array.from({ length: 700 }, (_, i) => `w${i}`).join(' ');
    const cut = fitTokens(long, encode, decode);
    expect(encode(cut)).toHaveLength(MAX_TOKENS);
    expect(encode(cut).at(-1)).toBe(1);
    expect(long.startsWith(cut)).toBe(true);
  });
});
