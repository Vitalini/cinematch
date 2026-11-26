import { z } from 'zod';
import { registerAddTitleJob } from './add-title.ts';
import { registerCatalogJobs } from './job-kinds.ts';
import { deleteBackup, deletePreRestore, downloadBackup, listBackups, registerBackupJobs, requireBackup } from './backups.ts';
import { cancelJob, currentJob, getJob, jobKinds, listJobs, startJob } from './jobs.ts';
import { AdminError, adminMemoryRoute, adminRoute, json, readJson } from './http.ts';

let registered = false;
/** Registers the job kinds once per process; later units add theirs here. */
export function ensureJobKinds(): void {
  if (registered) return;
  registered = true;
  registerCatalogJobs();
  registerBackupJobs();
  registerAddTitleJob();
}

const startBody = z.object({ kind: z.string().min(1).max(40), params: z.record(z.string(), z.unknown()).optional() }).strict();

const kindsView = () =>
  [...jobKinds()].map(([kind, k]) => ({ kind, label: k.label, needsModel: k.needsModel, network: k.network, changesCatalog: k.changesCatalog }));

/** `GET /api/admin/jobs`: the job kinds and the last 20 jobs. `POST`: starts a job, 202 with the job. */
export const listJobsRoute = adminRoute(async ({ rt }) => {
  ensureJobKinds();
  return json({ kinds: kindsView(), jobs: await listJobs(rt.db) });
});

export const startJobRoute = adminRoute(async ({ rt, req }) => {
  ensureJobKinds();
  const body = await readJson(req, startBody);
  return json({ job: await startJob(rt, body.kind, body.params ?? {}) }, 202);
});

/** `GET /api/admin/jobs/current`: the running job, else the last finished one; served from memory, also during a restore. */
export const currentJobRoute = adminMemoryRoute(async () => json({ job: currentJob() }));

export const getJobRoute = adminRoute<{ id: string }>(async ({ rt, params }) => {
  const job = await getJob(rt.db, params.id);
  if (!job) throw new AdminError(404, 'not_found', 'No such job.');
  return json({ job });
});

export const cancelJobRoute = adminRoute<{ id: string }>(async ({ params }) => {
  if (!cancelJob(params.id)) throw new AdminError(409, 'invalid_request', 'This job is not running.');
  return json({ cancelling: true }, 202);
});

/** `GET /api/admin/backups`: backups and kept pre-restore folders. `POST`: starts a backup job. */
export const listBackupsRoute = adminRoute(async ({ rt }) => json(listBackups(rt)));
export const createBackupRoute = adminRoute(async ({ rt }) => {
  ensureJobKinds();
  return json({ job: await startJob(rt, 'backup', {}) }, 202);
});

type NameParams = { name: string };
/** `GET /api/admin/backups/<name>`: the backup as a .tar.gz download. `DELETE`: removes it, or a pre-restore folder. */
export const downloadBackupRoute = adminRoute<NameParams>(async ({ rt, params }) => downloadBackup(rt, params.name));
export const deleteBackupRoute = adminRoute<NameParams>(async ({ rt, params }) => {
  if (params.name.includes('.pre-restore-')) deletePreRestore(rt, params.name);
  else deleteBackup(rt, params.name);
  return json({ deleted: true });
});
/** `POST /api/admin/backups/<name>/restore`: starts the restore job. */
export const restoreBackupRoute = adminRoute<NameParams>(async ({ rt, params }) => {
  ensureJobKinds();
  requireBackup(rt, params.name);
  return json({ job: await startJob(rt, 'restore', { name: params.name }) }, 202);
});
