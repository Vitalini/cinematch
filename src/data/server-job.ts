import { resolve } from 'node:path';
import { ExitError } from '../cli.ts';
import { DEFAULT_DATABASE_URL, pgliteDir } from '../db/client.ts';
import { liveServer, type ServerMarker } from '../db/server-marker.ts';
import type { JobView } from '../server/admin/jobs.ts';
import { realSleep } from './http-cache.ts';

const POLL_MS = 1000;
const DEFAULT_PORT = 4310;

/** Stops before the default folder opens when a server without a marker (an older version) answers on the default port. */
export async function refuseUnmarkedServer(dataDir: string): Promise<void> {
  if (resolve(dataDir) !== resolve(pgliteDir(DEFAULT_DATABASE_URL)!)) return;
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const answers = await fetch(`http://127.0.0.1:${port}/api/v1/health`, { signal: AbortSignal.timeout(10_000) }).then(
    (res) => res.status !== 404,
    // A server too busy to answer in time is still a server.
    (err: unknown) => (err as Error).name === 'TimeoutError',
  );
  if (answers) throw new Error(`A server answers on port ${port}, and ${dataDir} has no marker of a running server. It may hold the folder, which takes one process at a time. Stop that server, or start it again on this version, and run the command again.`);
}

/** The lines of `next` after the ones already printed; the server keeps only the last lines of a log. */
function newLines(seen: readonly string[], next: readonly string[]): string[] {
  const dropped = seen.findIndex((_, i) => seen.slice(i).every((line, j) => next[j] === line));
  return next.slice(dropped < 0 ? 0 : seen.length - dropped);
}

async function errorOf(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ?? `The server answered HTTP ${res.status}.`;
}

/**
 * Starts an admin job on the running server, prints its log and returns the job when it has ended,
 * in any status. In token mode it signs in with `ADMIN_TOKEN` from the environment. Without access
 * to the admin it throws an `ExitError` with code 2.
 */
export async function runServerJob(server: ServerMarker, kind: string, params: unknown, io: { log: (line: string) => void; sleep: (ms: number) => Promise<void> }): Promise<JobView> {
  const origin = `http://127.0.0.1:${server.port}`;
  let cookie = '';
  const call = async (path: string, body?: unknown): Promise<Response> => {
    try {
      return await fetch(`${origin}/api/admin${path}`, {
        headers: { cookie, ...(body !== undefined && { origin, 'content-type': 'application/json' }) },
        ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }),
      });
    } catch (err) {
      throw new Error(`The server (pid ${server.pid}) does not answer on port ${server.port}. If no server runs, delete ${server.file}.`, { cause: err });
    }
  };
  const jobOf = async (res: Response): Promise<JobView | null> => {
    if (!res.ok) throw new Error(await errorOf(res));
    return ((await res.json()) as { job: JobView | null }).job;
  };

  let started = await call('/jobs', { kind, params });
  if (started.status === 401) {
    const token = process.env.ADMIN_TOKEN?.trim();
    if (!token) throw new ExitError(`The server on port ${server.port} asks for its admin token. Set ADMIN_TOKEN to the token of the server and run the command again.`, 2);
    const login = await call('/session', { token });
    if (!login.ok) throw new ExitError(`The server on port ${server.port} refused ADMIN_TOKEN: ${await errorOf(login)}`, 2);
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    started = await call('/jobs', { kind, params });
  }
  if (started.status === 404) {
    throw new ExitError(`The server on port ${server.port} holds the data folder and its admin is off. Start it with ADMIN_LOCAL=1, or with an ADMIN_TOKEN of 24 or more characters, and run the command again.`, 2);
  }
  let job = (await jobOf(started))!;
  const { id } = job;
  io.log(`"${job.label}" runs on the server on port ${server.port}; Admin, Jobs can cancel it`);
  let seen: string[] = [];
  for (;;) {
    newLines(seen, job.log).forEach((line) => io.log(line));
    seen = job.log;
    if (job.status !== 'running') return job;
    await io.sleep(POLL_MS);
    // The current job is served from memory, also while a backup holds the database.
    const current = await jobOf(await call('/jobs/current'));
    if (current?.id === id) job = current;
    else {
      // Another job follows this one; the record is in the database, which answers 503 while a backup copies it.
      const ended = await call(`/jobs/${id}`);
      if (ended.status !== 503) job = (await jobOf(ended))!;
    }
  }
}

export interface CommandIo {
  log?: (line: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Runs the job on the server that holds the data folder of `url`, and throws when it does not end
 * well. False when no server holds the folder: the command then opens it itself.
 */
export async function runOnLiveServer(url: string, kind: string, params: unknown, { log = console.log, sleep = realSleep }: CommandIo): Promise<boolean> {
  const dataDir = pgliteDir(url);
  if (!dataDir) return false;
  const server = liveServer(dataDir);
  if (!server) {
    await refuseUnmarkedServer(dataDir);
    return false;
  }
  const job = await runServerJob(server, kind, params, { log, sleep });
  if (job.status !== 'done') throw new Error(job.error ?? `The job on the server was ${job.status}.`);
  return true;
}
