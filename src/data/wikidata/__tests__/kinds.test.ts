import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { film, filmText } from '../../../db/schema.ts';
import { readStep } from '../../setup-state.ts';
import type { WikidataClient } from '../client.ts';
import { kindsReady, storeKinds } from '../kinds.ts';
import { refreshFacts } from '../refresh.ts';
import { answer, FILM } from './fixtures/one-title-network.ts';

/** Says that the films of `animated` are animated; `failAt` makes that request (1-based) fail. */
function client(animated: readonly string[], failAt?: number): WikidataClient & { asked: string[][] } {
  const asked: string[][] = [];
  return {
    asked,
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(q) {
      if (!q.includes('VALUES ?animatedClass')) return answer(q);
      const ids = [...q.slice(0, q.indexOf('}')).matchAll(/wd:(Q\d+)/g)].map((m) => m[1]!);
      asked.push(ids);
      if (asked.length === failAt) throw new Error('network down');
      return animated.filter((id) => ids.includes(id)).map((id) => ({ film: id }));
    },
  };
}

let h: DbHandle;
beforeEach(async () => {
  h = await openDb('memory:');
}, 60_000);
afterEach(async () => {
  await h.close();
});

it('fills the films without an answer and leaves the ranking genres, and a stopped run goes on', async () => {
  const films = [
    { id: 'Q1', title: 'One', genreBuckets: ['action'] },
    { id: 'Q2', title: 'Two', genreBuckets: ['comedy'], genreQids: ['Q860626'] },
    { id: 'Q3', title: 'Three', genreBuckets: ['comedy'] },
  ];
  await h.db.insert(film).values(films);
  await h.db.insert(filmText).values({ filmId: 'Q3', textEn: 'Three', leadExcerpt: 'Three is a 1999 comedy horror film.', wordCount: 1, textQuality: 'thin', textHash: 'x' });
  const stored = async () => (await h.db.select({ id: film.id, g: film.genreBuckets, k: film.kindBuckets, l: film.leadKinds }).from(film).orderBy(asc(film.id))).map((r) => [r.id, r.g, r.k, r.l]);

  await expect(storeKinds(h.db, client(['Q1'], 2), { chunk: 2 })).rejects.toThrow('network down');
  expect(await stored()).toEqual([['Q1', ['action'], ['animation'], []], ['Q2', ['comedy'], ['comedy', 'romance'], []], ['Q3', ['comedy'], null, null]]);
  expect(await kindsReady(h.db)).toBe(false);

  const resumed = client(['Q1']);
  expect(await storeKinds(h.db, resumed, { chunk: 2 })).toEqual({ films: 3, not_asked: 0, with_kinds: 3, wider: 3, added_animation: 1, added_romance: 1, added_horror: 1, added_comedy: 0, asked: 1 });
  expect(resumed.asked).toEqual([['Q3']]);
  expect((await stored())[2]).toEqual(['Q3', ['comedy'], [], ['comedy', 'horror']]);
  expect(await kindsReady(h.db)).toBe(true);
  expect((await readStep(h.db, 'kinds'))?.counts).toMatchObject({ films: 3, asked: 1 });
});

it('keeps the kinds of the article when the facts are refreshed', async () => {
  await h.db.insert(film).values({ id: FILM, title: 'Die Hard', runtimeMin: 131, kindBuckets: ['comedy'], leadKinds: ['thriller'] });
  await refreshFacts(h.db, client([FILM]), { ids: [FILM] });
  const [row] = await h.db.select({ k: film.kindBuckets, l: film.leadKinds }).from(film).where(eq(film.id, FILM));
  expect(row!.k).toContain('animation');
  expect(row!.k).not.toContain('comedy');
  expect(row!.l).toEqual(['thriller']);
});
