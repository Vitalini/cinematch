import { asc } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openDb } from '../../../db/client.ts';
import { film } from '../../../db/schema.ts';
import { normalizeTitle } from '../../../server/search.ts';
import { readStep } from '../../setup-state.ts';
import { altKeysOf, storeAltTitles } from '../alt-titles.ts';
import type { Row, WikidataClient } from '../client.ts';

const ANSWERS: Row[] = [
  { film: 'Q465773', value: 'Le Salaire de la peur' },
  { film: 'Q465773', value: 'Le Salaire de la peur' },
  { film: 'Q466101', value: 'La Haine' },
  { film: 'Q1', value: 'Ladri di biciclette' },
  { film: 'Q1', value: 'Ladri di Biciclette!' },
];

/** Answers the alternate-title query for the asked films; `failAt` makes that request (1-based) fail. */
function client(failAt?: number): WikidataClient & { asked: string[][] } {
  const asked: string[][] = [];
  return {
    asked,
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(q) {
      const ids = [...q.matchAll(/wd:(Q\d+)/g)].map((m) => m[1]!);
      asked.push(ids);
      if (asked.length === failAt) throw new Error('network down');
      return ANSWERS.filter((r) => ids.includes(r.film!));
    },
  };
}

const films = [
  { id: 'Q1', title: 'Bicycle Thieves' },
  { id: 'Q465773', title: 'The Wages of Fear' },
  { id: 'Q466101', title: 'La Haine' },
];

describe('alternate titles', () => {
  it('folds an original title to the key search uses, and drops one equal to the title key', () => {
    expect(altKeysOf('The Wages of Fear', ['Le Salaire de la peur', 'LE SALAIRE DE LA PEUR'])).toEqual([normalizeTitle('Le Salaire de la peur')]);
    expect(altKeysOf('La Haine', ['La Haine', 'la haine'])).toEqual([]);
    expect(altKeysOf('Amélie', ['Le Fabuleux Destin d’Amélie Poulain', 'Amelie'])).toEqual(['le fabuleux destin damelie poulain']);
  });

  it('stores the keys of every film, an empty list when none differs, and resumes at the next chunk', async () => {
    const h = await openDb('memory:');
    try {
      await h.db.insert(film).values(films);
      const failing = client(2);
      await expect(storeAltTitles(h.db, failing, { chunk: 2 })).rejects.toThrow('network down');
      const read = () => h.db.select({ id: film.id, k: film.altKeys }).from(film).orderBy(asc(film.id));
      // The first chunk is stored; the failed chunk is not.
      expect(await read()).toEqual([
        { id: 'Q1', k: ['ladri di biciclette'] },
        { id: 'Q465773', k: ['le salaire de la peur'] },
        { id: 'Q466101', k: null },
      ]);

      const resumed = client();
      expect(await storeAltTitles(h.db, resumed, { chunk: 2 })).toEqual({ films: 1, withKeys: 0, keys: 0 });
      expect(resumed.asked).toEqual([['Q466101']]);
      expect((await read())[2]).toEqual({ id: 'Q466101', k: [] });
      expect((await readStep(h.db, 'alt-titles'))?.counts).toMatchObject({ films: 1, with_keys: 0, keys: 0 });

      const again = client();
      expect(await storeAltTitles(h.db, again)).toEqual({ films: 0, withKeys: 0, keys: 0 });
      expect(again.asked).toEqual([]);
    } finally {
      await h.close();
    }
  }, 60_000);
});
