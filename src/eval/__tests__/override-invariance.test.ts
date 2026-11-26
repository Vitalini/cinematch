import { getTableColumns, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { adminTitle, film } from '../../db/schema.ts';
import { writeOverride } from '../../server/overrides.ts';
import { loadEvalCatalog, type EvalCatalog } from '../run.ts';

let h: DbHandle;
beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
}, 60_000);
afterAll(async () => {
  await h.close();
});

const snapshot = ({ films, info, baseline, catalogVersion, catalogChecksum }: EvalCatalog) => ({ films, info, baseline, catalogVersion, catalogChecksum });

describe('the evaluation ignores the admin', () => {
  it('reads the same catalog after edits, a hide and a hand-added film', async () => {
    const before = snapshot(await loadEvalCatalog(h.db));

    await writeOverride(h.db, 'film', 'Q3404003', { runtimeMin: 80, genreBuckets: ['comedy'], tone: 5, title: 'Edited' });
    await writeOverride(h.db, 'film', 'Q20382729', { hidden: true });
    // A hand-added film: a copy of Memento under a new id, with its vector, marked as added.
    const cols = Object.values(getTableColumns(film)).map((c) => c.name).filter((c) => c !== 'id');
    const list = sql.raw(cols.join(', '));
    await h.db.execute(sql`insert into film (id, ${list}) select 'Q999000001', ${list} from film where id = 'Q190525'`);
    await h.db.execute(sql`insert into film_embedding (film_id, model, embedding, text_hash) select 'Q999000001', model, embedding, text_hash from film_embedding where film_id = 'Q190525'`);
    await h.db.insert(adminTitle).values({ kind: 'film', titleId: 'Q999000001', input: 'qid' });

    const after = snapshot(await loadEvalCatalog(h.db));
    expect(after.catalogChecksum).toBe(before.catalogChecksum);
    expect(after).toEqual(before);
  });
});
