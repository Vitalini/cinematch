import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { loadEnv } from '../../config/env.ts';
import { openDb } from '../../db/client.ts';
import { adminJob } from '../../db/schema.ts';
import { trySweepFilmImages } from '../film-images/sweep.ts';
import { behindGate } from '../gate.ts';
import { getRuntime, swapDatabase, type Runtime } from '../runtime.ts';
import { folderBytes } from './overview.ts';
import { AdminError } from './http.ts';
import { registerJobKind, setBeforeCatalogJob, type JobContext } from './jobs.ts';
import { z } from 'zod';

/**
 * Backups are copies of the PGlite data folder, taken behind the maintenance gate after a
 * CHECKPOINT, with a JSON sidecar. A gzip dump (`dumpDataDir`) held about three times the folder
 * in memory on a full catalog, so a folder copy is used instead. Restore renames the live folder
 * to `<folder>.pre-restore-<stamp>`, copies the backup in, migrates it and reopens; on any failure
 * the original folder is put back.
 */

export type BackupKind = 'manual' | 'auto';
export const AUTO_KEEP = 5;
const NAME_RE = /^[\w.-]+$/;

export interface BackupInfo {
  name: string;
  kind: BackupKind;
  createdAt: string;
  catalogVersion: string;
  counts: { films: number; series: number; profiles: number };
  bytes: number;
}

export interface PreRestoreFolder {
  name: string;
  createdAt: string;
  bytes: number;
}

function liveDir(rt: Runtime): string {
  const dir = rt.handle?.dataDir;
  if (!dir) throw new AdminError(409, 'not_available', 'Backups work on a PGlite data folder only. On Postgres, use pg_dump.');
  return resolve(dir);
}

// The backup folder is runtime data: the ignore comment keeps the build from tracing the whole project.
export const backupDir = (dataDir: string) => resolve(/*turbopackIgnore: true*/ loadEnv().BACKUP_DIR || `${dataDir}-backups`);

/** A backup name inside the backup folder; anything else (a slash, `..`) is refused. */
function backupPath(dir: string, name: string): string {
  if (!NAME_RE.test(name) || name.startsWith('.')) throw new AdminError(400, 'invalid_request', 'Not a backup name.');
  const path = resolve(dir, name);
  if (!path.startsWith(dir + sep)) throw new AdminError(400, 'invalid_request', 'Not a backup name.');
  return path;
}

/**
 * A finished backup: the folder and its `<name>.json` record. A `.partial` copy, a record file name
 * or a folder without a record is not one, so it cannot be restored, downloaded or half-deleted.
 */
function existingBackup(dir: string, name: string): string {
  const path = backupPath(dir, name);
  if (/\.(?:json|partial)$/.test(name)) throw new AdminError(400, 'invalid_request', 'Not a backup name.');
  if (!existsSync(path) || !existsSync(`${path}.json`)) throw new AdminError(404, 'not_found', 'No such backup.');
  return path;
}

/** Answers 400 or 404 before a restore job starts for a name that is not a finished backup. */
export const requireBackup = (rt: Runtime, name: string): void => void existingBackup(backupDir(liveDir(rt)), name);

/** UTC to the millisecond, e.g. 20261126T201813123Z. */
const stamp = (d = new Date()) => d.toISOString().replace(/[-:.]/g, '');

export async function createBackup(rt: Runtime, kind: BackupKind): Promise<BackupInfo> {
  const live = liveDir(rt);
  const dir = backupDir(live);
  mkdirSync(dir, { recursive: true });
  let name = `cinematch-${stamp()}-${kind}`;
  for (let i = 2; existsSync(backupPath(dir, name)); i++) name = `cinematch-${stamp()}-${kind}-${i}`;
  const target = backupPath(dir, name);
  const res = await rt.db.execute<{ films: number; series: number; profiles: number }>(sql`
    select (select count(*)::int from film) as films, (select count(*)::int from tv_series) as series, (select count(*)::int from profile) as profiles`);
  const tmp = `${target}.partial`;
  // No request runs during the copy, and the copy is synchronous, so nothing writes to the folder.
  await behindGate(async () => {
    await rt.db.execute(sql`checkpoint`);
    try {
      cpSync(live, tmp, { recursive: true });
    } catch (err) {
      rmSync(tmp, { recursive: true, force: true });
      throw err;
    }
  });
  renameSync(tmp, target);
  const info: BackupInfo = { name, kind, createdAt: new Date().toISOString(), catalogVersion: rt.catalogVersion, counts: res.rows[0]!, bytes: folderBytes(target, 0) };
  writeFileSync(`${target}.json`, JSON.stringify(info, null, 2));
  if (kind === 'auto') rotate(dir);
  return info;
}

/** Keeps the five newest automatic backups. */
function rotate(dir: string): void {
  for (const b of listIn(dir).filter((b) => b.kind === 'auto').slice(AUTO_KEEP)) removeBackup(dir, b.name);
}

function listIn(dir: string): BackupInfo[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => {
      try {
        const info = JSON.parse(readFileSync(join(dir, f), 'utf8')) as BackupInfo;
        return existsSync(join(dir, info.name)) ? [info] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

function removeBackup(dir: string, name: string): void {
  const path = backupPath(dir, name);
  rmSync(path, { recursive: true, force: true });
  rmSync(`${path}.json`, { force: true });
}

export function listBackups(rt: Runtime): { backups: BackupInfo[]; preRestore: PreRestoreFolder[] } {
  const live = liveDir(rt);
  const parent = dirname(live);
  const prefix = `${basename(live)}.pre-restore-`;
  const preRestore = readdirSync(parent)
    .filter((f) => f.startsWith(prefix))
    .map((f) => ({ name: f, createdAt: f.slice(prefix.length), bytes: folderBytes(join(parent, f), 0) }))
    .sort((a, b) => b.name.localeCompare(a.name));
  return { backups: listIn(backupDir(live)), preRestore };
}

export function deleteBackup(rt: Runtime, name: string): void {
  const dir = backupDir(liveDir(rt));
  existingBackup(dir, name);
  removeBackup(dir, name);
}

/** Deletes a folder a restore kept; only `<data folder>.pre-restore-*` names are accepted. */
export function deletePreRestore(rt: Runtime, name: string): void {
  const live = liveDir(rt);
  if (!NAME_RE.test(name) || !name.startsWith(`${basename(live)}.pre-restore-`)) throw new AdminError(400, 'invalid_request', 'Not a pre-restore folder.');
  const path = join(dirname(live), name);
  if (!existsSync(path)) throw new AdminError(404, 'not_found', 'No such folder.');
  rmSync(path, { recursive: true, force: true });
}

/** A gzipped tar of a backup folder, streamed by the system `tar`. */
export function downloadBackup(rt: Runtime, name: string): Response {
  const dir = backupDir(liveDir(rt));
  const path = existingBackup(dir, name);
  const tar = spawn('tar', ['-czf', '-', '-C', path, '.'], { stdio: ['ignore', 'pipe', 'ignore'] });
  // A missing `tar` or a failed archive ends the download with an error instead of the process.
  tar.on('error', (err) => tar.stdout?.destroy(err));
  tar.on('close', (code) => {
    if (code) tar.stdout?.destroy(new Error(`tar exited with ${code}`));
  });
  return new Response(Readable.toWeb(tar.stdout) as ReadableStream, {
    headers: { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="${name}.tar.gz"`, 'cache-control': 'no-store' },
  });
}

/**
 * Replaces the live folder with a backup. The replaced folder is kept as `.pre-restore-<stamp>`.
 * Returns the runtime on the restored data.
 */
export async function restoreBackup(name: string, ctx?: Pick<JobContext, 'log'>): Promise<{ runtime: Runtime; kept: string }> {
  const rt = await getRuntime();
  const live = liveDir(rt);
  const source = existingBackup(backupDir(live), name);
  const kept = `${live}.pre-restore-${stamp()}`;
  const runtime = await swapDatabase(async () => {
    renameSync(live, kept);
    try {
      cpSync(source, live, { recursive: true });
      // Opening applies any migration the backup predates; a broken copy throws here.
      const check = await openDb(`pglite:${live}`);
      await check.close();
    } catch (err) {
      rmSync(live, { recursive: true, force: true });
      renameSync(kept, live);
      throw err;
    }
  });
  // The backup may hold other rows, or rows past their age limit.
  await trySweepFilmImages(runtime.db);
  try {
    ctx?.log(`restore: ${name} is live; the replaced folder is ${basename(kept)}`);
  } catch {
    // A cancel that arrives after the swap changes nothing: the restore is live and the job ends done.
  }
  return { runtime, kept: basename(kept) };
}

/** The restore job's own row, written into the restored database so its end is recorded there. */
async function adoptJobRow(rt: Runtime, ctx: JobContext, kind: string, params: unknown): Promise<void> {
  await rt.db.insert(adminJob).values({ id: ctx.id, kind, params, status: 'running', startedAt: sql`now()` }).onConflictDoNothing();
}

export function registerBackupJobs(): void {
  registerJobKind('backup', {
    label: 'Create a backup',
    params: z.object({}).strict(),
    needsModel: false,
    network: false,
    changesCatalog: false,
    async run(ctx) {
      const info = await createBackup(ctx.rt, 'manual');
      ctx.log(`backup: ${info.name}, ${Math.round(info.bytes / 1048576)} MB`);
      return info;
    },
  });
  registerJobKind('restore', {
    label: 'Restore a backup',
    params: z.object({ name: z.string().regex(NAME_RE).max(200) }).strict(),
    needsModel: false,
    network: false,
    changesCatalog: false,
    async run(ctx, params) {
      const { runtime, kept } = await restoreBackup(params.name, ctx);
      ctx.rt = runtime;
      await adoptJobRow(runtime, ctx, 'restore', params);
      return { restored: params.name, kept };
    },
  });
  setBeforeCatalogJob(async (ctx) => {
    if (!ctx.rt.handle?.dataDir) return ctx.log('backup: skipped, the database is not a PGlite folder');
    const info = await createBackup(ctx.rt, 'auto');
    ctx.log(`backup: ${info.name}`);
  });
}
