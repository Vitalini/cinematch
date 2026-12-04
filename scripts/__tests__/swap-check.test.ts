import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb } from '../../src/db/client.ts';
import { profile } from '../../src/db/schema.ts';
import { compareTables, readTables, SWAP_TABLES } from '../swap-check.ts';

const root = mkdtempSync(join(tmpdir(), 'cm-swap-'));
const [live, next] = [join(root, 'live'), join(root, 'next')];

beforeAll(async () => {
  const h = await openDb(`pglite:${live}`);
  await h.db.insert(profile).values({ label: 'First' });
  await h.close();
  cpSync(live, next, { recursive: true });
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('the swap check', () => {
  it('finds two copies of one folder equal', async () => {
    const a = await readTables(live);
    expect(Object.keys(a)).toEqual(Object.keys(SWAP_TABLES));
    expect(a.profile?.rows).toBe(1);
    expect(compareTables(a, await readTables(next))).toEqual([]);
  });

  it('names the table when the live folder gains a profile row', async () => {
    const h = await openDb(`pglite:${live}`);
    await h.db.insert(profile).values({ label: 'Second' });
    await h.close();
    const differences = compareTables(await readTables(live), await readTables(next));
    expect(differences).toHaveLength(1);
    expect(differences[0]).toMatch(/^profile: live 2 rows, latest .+; next 1 rows, latest /);
  });

  it('refuses a folder that holds no database', async () => {
    await expect(readTables(join(root, 'missing'))).rejects.toThrow(/not a PGlite folder/);
  });
});
