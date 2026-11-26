import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { vector } from '@electric-sql/pglite-pgvector';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb } from '../../../db/client.ts';
import { profile } from '../../../db/schema.ts';
import { fromRoot } from '../../../paths.ts';
import { getRuntime, type Runtime } from '../../runtime.ts';
import { backupDir, createBackup, deleteBackup, listBackups, restoreBackup } from '../backups.ts';

const root = mkdtempSync(join(tmpdir(), 'cm-backup-'));
const live = join(root, 'pglite');

beforeAll(async () => {
  process.env.DATABASE_URL = `pglite:${live}`;
  process.env.COOKIE_SECRET = 'test-secret-test-secret-test-secret';
  delete process.env.BACKUP_DIR;
}, 60_000);
afterAll(async () => {
  await (await getRuntime()).handle;
  rmSync(root, { recursive: true, force: true });
});

const rt = () => getRuntime();
const label = async (r: Runtime) => (await r.db.select({ label: profile.label }).from(profile))[0]?.label ?? null;
const mb = (n: number) => Math.round(n / 1048576);

describe('backups and restore on a PGlite folder', () => {
  it('backs up, restores the old data and keeps the replaced folder', async () => {
    const r = await rt();
    await r.db.insert(profile).values({ label: 'before' });
    const rssBefore = process.memoryUsage().rss;
    const b = await createBackup(r, 'manual');
    console.log(`backup of ${mb(b.bytes)} MB; rss grew by ${mb(process.memoryUsage().rss - rssBefore)} MB`);
    expect(listBackups(r).backups.map((x) => x.name)).toEqual([b.name]);
    await r.db.update(profile).set({ label: 'after' });

    const { runtime, kept } = await restoreBackup(b.name);
    expect(await label(runtime)).toBe('before');
    expect(await rt()).toBe(runtime);
    const old = await openDb(`pglite:${join(root, kept)}`);
    expect((await old.db.select({ label: profile.label }).from(profile))[0]!.label).toBe('after');
    await old.close();
    expect(listBackups(runtime).preRestore.map((p) => p.name)).toEqual([kept]);
  });

  it('puts the original folder back when the backup cannot be opened', async () => {
    const r = await rt();
    await r.db.update(profile).set({ label: 'current' });
    const b = await createBackup(r, 'manual');
    // Truncate the copy: remove the catalog files, so Postgres cannot start on it.
    rmSync(join(backupDir(live), b.name, 'global'), { recursive: true, force: true });
    await expect(restoreBackup(b.name)).rejects.toThrow();
    expect(await label(await rt())).toBe('current');
  });

  it('migrates a backup taken before the admin tables existed', async () => {
    const old = join(root, 'old');
    const migrations = join(root, 'mig');
    cpSync(fromRoot('drizzle'), migrations, { recursive: true });
    const journalPath = join(migrations, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ tag: string }> };
    journal.entries = journal.entries.filter((e) => !e.tag.startsWith('0003'));
    writeFileSync(journalPath, JSON.stringify(journal));
    const client = new PGlite({ dataDir: old, extensions: { vector, pg_trgm } });
    await migrate(drizzle(client), { migrationsFolder: migrations });
    await client.close();
    const name = 'cinematch-old-manual';
    cpSync(old, join(backupDir(live), name), { recursive: true });
    writeFileSync(join(backupDir(live), `${name}.json`), JSON.stringify({ name, kind: 'manual', createdAt: '2026-01-01T00:00:00.000Z', catalogVersion: 'x', counts: {}, bytes: 0 }));
    const { runtime } = await restoreBackup(name);
    const res = await runtime.db.execute(sql`select count(*)::int as n from admin_job`);
    expect(res.rows).toEqual([{ n: 0 }]);
    await runtime.db.select().from(profile).where(eq(profile.label, 'x'));
  });

  it('refuses names that leave the backup folder', async () => {
    const r = await rt();
    for (const bad of ['../pglite', 'a/b', '..', '.hidden']) expect(() => deleteBackup(r, bad), bad).toThrow(/Not a backup name/);
    await expect(restoreBackup('../pglite')).rejects.toThrow(/Not a backup name/);
  });

  it('keeps the five newest automatic backups', async () => {
    const r = await rt();
    for (let i = 0; i < 7; i++) await createBackup(r, 'auto');
    const autos = listBackups(r).backups.filter((b) => b.kind === 'auto');
    expect(autos).toHaveLength(5);
    expect(readdirSync(backupDir(live)).filter((f) => f.includes('-auto') && !f.endsWith('.json'))).toHaveLength(5);
  });

  it('reports that a database without a data folder cannot be backed up', async () => {
    const h = await openDb('memory:');
    const fake = { ...(await rt()), handle: { dataDir: h.dataDir, dump: null } } as Runtime;
    await expect(createBackup(fake, 'manual')).rejects.toMatchObject({ code: 'not_available' });
    await h.close();
    expect(existsSync(live)).toBe(true);
  });
});
