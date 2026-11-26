import { z } from 'zod';
import { registerCatalogJobs } from './job-kinds.ts';
import { cancelJob, currentJob, getJob, jobKinds, listJobs, startJob } from './jobs.ts';
import { AdminError, adminMemoryRoute, adminRoute, json, readJson } from './http.ts';

let registered = false;
/** Registers the job kinds once per process; later units add theirs here. */
export function ensureJobKinds(): void {
  if (registered) return;
  registered = true;
  registerCatalogJobs();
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
