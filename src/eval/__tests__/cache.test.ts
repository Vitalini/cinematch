import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { recommend } from '../../engine/recommend.ts';
import { DEFAULT_WEIGHTS } from '../../engine/weights.ts';
import type { GoldenQuery } from '../golden.ts';
import { cacheCandidates, loadEvalCatalog, prepareQueries, rankCached, type EvalCatalog } from '../run.ts';
import { NO_NAMES } from '../../server/text-names.ts';

const noEmbedder: Embedder = {
  model: 'none',
  dim: 768,
  async embed() {
    throw new Error('no text query in this test');
  },
};

let h: DbHandle;
let catalog: EvalCatalog;

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  catalog = await loadEvalCatalog(h.db);
}, 60_000);
afterAll(async () => {
  await h.close();
});

describe('the tuning cache', () => {
  it('ranks every query exactly as recommend does, catalog scales included', async () => {
    const love = [byTitle('Arrival'), byTitle('Prisoners'), byTitle('Sicario')];
    const queries: GoldenQuery[] = [
      { id: 'c01', kind: 'mood', text: 'tense', request: { moodId: 'tense', company: 'solo' }, profile: { love } },
      { id: 'c02', kind: 'seed', text: 'like Die Hard', request: { seed: { filmId: byTitle('Die Hard'), modifiers: [] }, company: 'solo' }, profile: { love } },
    ];
    const prepared = await prepareQueries(queries, catalog, { embedder: noEmbedder, names: NO_NAMES });
    const cached = await cacheCandidates(prepared, catalog);
    for (const p of prepared) {
      const fromCache = rankCached(p, cached, DEFAULT_WEIGHTS);
      const live = await recommend(p.input, { source: catalog.source, weights: DEFAULT_WEIGHTS });
      expect(fromCache.items.map((i) => [i.filmId, i.reasons.map((r) => r.kind)])).toEqual(live.items.map((i) => [i.filmId, i.reasons.map((r) => r.kind)]));
    }
  });
});
