import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
import { backupDir, createBackup, deleteBackup, listBackups, requireBackup, restoreBackup, type BackupKind } from '../backups.ts';

const root = mkdtempSync(join(tmpdir(), 'cm-backup-'));
const live = join(root, 'pglite');

beforeAll(async () => {
  process.env.DATABASE_URL = `pglite:${live}`;
  process.env.COOKIE_SECRET = 'test-secret-test-secret-test-secret';
  process.env.CINEMATCH_CACHE_ROOT = join(root, 'cache');
  delete process.env.BACKUP_DIR;
}, 60_000);
afterAll(async () => {
  rmSync(root, { recursive: true, force: true });
});

const rt = () => getRuntime();
const label = async (r: Runtime) => (await r.db.select({ label: profile.label }).from(profile))[0]?.label ?? null;
/** A backup record with a folder of one small file, for a test that never opens it: a real copy of the data folder is 39 MB. */
function placeBackup(name: string, kind: BackupKind, createdAt: string): void {
  const dir = backupDir(live);
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, 'PG_VERSION'), '18');
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ name, kind, createdAt, catalogVersion: 'x', counts: {}, bytes: 0 }));
}
const mb = (n: number) => Math.round(n / 1048576);

// Every step here copies or opens a whole data folder, so the disk of a busy machine sets the time. No test checks the
// speed: the limit only ends a copy or a restore that never comes back.
describe('backups and restore on a PGlite folder', { timeout: 120_000 }, () => {
  it('backs up, restores the old data and keeps the replaced folder', async () => {
    const r = await rt();
    await r.db.insert(profile).values({ label: 'before' });
    const rssBefore = process.memoryUsage().rss;
    const b = await createBackup(r, 'manual');
    console.log(`backup of ${mb(b.bytes)} MB; rss grew by ${mb(process.memoryUsage().rss - rssBefore)} MB`);
    expect(listBackups(r).backups.map((x) => x.name)).toEqual([b.name]);
    await r.db.update(profile).set({ label: 'after' });
    // The restored rows name no image, so the files of the replaced data go.
    const images = join(root, 'cache', 'tmdb-images');
    mkdirSync(images, { recursive: true });
    writeFileSync(join(images, 'Q1-poster-0123456789ab-w154-20000'), 'x');

    const { runtime, kept } = await restoreBackup(b.name);
    expect(await label(runtime)).toBe('before');
    expect(readdirSync(images)).toEqual([]);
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
    journal.entries = journal.entries.filter((e) => Number(e.tag.slice(0, 4)) <= 2);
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

  it('refuses a partial copy, a record file and a folder without its record', async () => {
    const r = await rt();
    const dir = backupDir(live);
    const name = 'cinematch-whole-manual';
    placeBackup(name, 'manual', '2026-01-02T00:00:00.000Z');
    for (const other of [`${name}.partial`, 'cinematch-no-record']) cpSync(join(dir, name), join(dir, other), { recursive: true });
    for (const bad of [`${name}.partial`, `${name}.json`]) {
      expect(() => deleteBackup(r, bad), bad).toThrow(/Not a backup name/);
      await expect(restoreBackup(bad), bad).rejects.toThrow(/Not a backup name/);
      expect(() => requireBackup(r, bad), bad).toThrow(/Not a backup name/);
    }
    expect(() => requireBackup(r, 'cinematch-no-record')).toThrow(/No such backup/);
    expect(() => requireBackup(r, name)).not.toThrow();
    expect(() => deleteBackup(r, 'cinematch-no-record')).toThrow(/No such backup/);
    await expect(restoreBackup('cinematch-no-record')).rejects.toThrow(/No such backup/);
    expect(existsSync(join(dir, `${name}.json`))).toBe(true);
    deleteBackup(r, name);
    rmSync(join(dir, `${name}.partial`), { recursive: true, force: true });
    rmSync(join(dir, 'cinematch-no-record'), { recursive: true, force: true });
  });

  it('keeps the five newest automatic backups', async () => {
    const r = await rt();
    for (let i = 1; i <= 6; i++) placeBackup(`cinematch-day-${i}-auto`, 'auto', `2026-01-0${i}T00:00:00.000Z`);
    const newest = await createBackup(r, 'auto');
    const autos = listBackups(r).backups.filter((b) => b.kind === 'auto').map((b) => b.name);
    expect(autos).toEqual([newest.name, ...[6, 5, 4, 3].map((i) => `cinematch-day-${i}-auto`)]);
    expect(readdirSync(backupDir(live)).filter((f) => f.includes('-auto') && !f.endsWith('.json'))).toHaveLength(5);
  });

  it('reports that a database without a data folder cannot be backed up', async () => {
    const h = await openDb('memory:');
    const fake = { ...(await rt()), handle: { dataDir: h.dataDir } } as Runtime;
    await expect(createBackup(fake, 'manual')).rejects.toMatchObject({ code: 'not_available' });
    await h.close();
    expect(existsSync(live)).toBe(true);
  });
});
