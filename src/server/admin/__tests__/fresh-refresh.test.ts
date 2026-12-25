import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExitError } from '../../../cli.ts';
import { DAY as RELEASE_DAY, goodRun, sources } from '../../../data/releases/__tests__/sources.ts';
import { releasesCommand } from '../../../data/releases/refresh.ts';
import { STEP as RELEASES_STEP } from '../../../data/releases/window.ts';
import { freshCommand, STEP, type RefreshOptions } from '../../../data/wikidata/fresh.ts';
import { GENRE_ROOTS } from '../../../data/wikidata/genres.ts';
import { readStep } from '../../../data/setup-state.ts';
import { EMBEDDING_DIM, type Embedder } from '../../../data/embed/model.ts';
import { film, newRelease } from '../../../db/schema.ts';
import { getRuntime } from '../../runtime.ts';
import { setAccessConfig } from '../http.ts';
import { cancelJob, currentJob, settled } from '../jobs.ts';
import { currentJobRoute, getJobRoute, startJobRoute } from '../jobs-api.ts';
import { jobDeps } from '../net.ts';
import { installPeerTag } from '../peer.ts';
import { handleLogin } from '../session.ts';

const DAY = '2024-06-01';
const SECRET = 'test-secret-test-secret-test-secret';
const TOKEN = 'a-test-token-of-24-characters-or-more';

/** Runs inside the job right after it logs a line, so a test can act at an exact point of the run. */
let onJobLog: (line: string) => void = () => {};

let jobChunk: number | undefined;

/** The server takes the measured floor and whole chunks; the test needs films to enter, one per chunk. */
vi.mock('../../../data/wikidata/fresh.ts', async (load) => {
  const real = await load<typeof import('../../../data/wikidata/fresh.ts')>();
  const refreshFresh = (db: Parameters<typeof real.refreshFresh>[0], opts: RefreshOptions) => {
    jobChunk = opts.chunk;
    return real.refreshFresh(db, { ...opts, floor: 1000, chunk: 1, log: (line) => (opts.log?.(line), onJobLog(line)) });
  };
  return { ...real, refreshFresh };
});
vi.mock('../../../data/embed/model.ts', async (load) => {
  const real = await load<typeof import('../../../data/embed/model.ts')>();
  const embedder: Embedder = {
    model: 'fake',
    dim: real.EMBEDDING_DIM,
    embed: async (texts) =>
      texts.map((text) => {
        const v = new Float32Array(real.EMBEDDING_DIM);
        for (let i = 0; i < text.length; i++) v[(text.charCodeAt(i) * 7 + i) % EMBEDDING_DIM]! += 1;
        const norm = Math.hypot(...v);
        return v.map((x) => x / norm);
      }),
  };
  return { ...real, modelCached: () => true, getEmbedder: async () => embedder };
});

const root = mkdtempSync(join(tmpdir(), 'cm-fresh-job-'));
const live = join(root, 'pglite');
const marker = `${live}.server.json`;

/** Wikidata and the English Wikipedia for a few films released in August 2023; `refused` answers 400. */
let films: string[] = [];
let refused = false;
let genres = 200;
const answer: typeof fetch = async (input, init) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const url = new URL(String(input));
  if (url.hostname === 'en.wikipedia.org') {
    const pages = url.searchParams.get('titles')!.split('|').map((title) =>
      url.searchParams.get('prop') === 'pageviews' ? { title, pageviews: { '2024-05-31': 5000 } } : { title, extract: `${title} is a film about a long journey. `.repeat(12), lastrevid: 1 });
    return json({ query: { pages } });
  }
  if (refused) return json({}, 400);
  const q = new URLSearchParams(String(init?.body)).get('query')!;
  const named = films.filter((id) => q.includes(`wd:${id} `));
  let rows: Array<Record<string, string>> = [];
  if (q.includes('?any >= "2023-08-01')) rows = films.map((id) => ({ film: id, title: `Film ${id}`, date: '2023-08-10T00:00:00Z', precision: '11', dur: '100', label: `Film ${id}` }));
  else if (q.includes('VALUES ?root')) rows = Array.from({ length: genres }, (_, i) => ({ genre: `Q${7_000_000 + i}`, root: GENRE_ROOTS.action[0]! }));
  else if (q.includes('wikibase:sitelinks ?sl')) rows = named.map((id) => ({ film: id, sl: '5', title: `Film ${id}`, dur: '100' }));
  else if (q.includes('?firstDate')) rows = named.map((id) => ({ film: id, labelEn: `Film ${id}`, firstDate: '2023-08-10T00:00:00Z' }));
  return json({ results: { bindings: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, value]) => [k, { value }]))) } });
};

/** The admin routes that the command uses, behind a real HTTP server. */
const routes = async (req: Request): Promise<Response> => {
  const path = new URL(req.url).pathname;
  const params = (p: object) => ({ params: Promise.resolve(p) }) as never;
  if (path === '/api/admin/session') return handleLogin(req);
  if (path === '/api/admin/jobs') return startJobRoute(req, params({}));
  if (path === '/api/admin/jobs/current') return currentJobRoute(req, params({}));
  return getJobRoute(req, params({ id: path.split('/').at(-1) }));
};
const listen = async (server: Server) => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
};
const shut = (server: Server) => new Promise((done) => server.close(done));

let server: Server;
beforeAll(async () => {
  installPeerTag();
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? Buffer.concat(chunks).toString() : undefined;
    const out = await routes(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body }));
    res.writeHead(out.status, Object.fromEntries(out.headers)).end(await out.text());
  });
  vi.stubEnv('PORT', String(await listen(server)));
  vi.stubEnv('DATABASE_URL', `pglite:${live}`);
  vi.stubEnv('COOKIE_SECRET', SECRET);
  vi.stubEnv('BACKUP_DIR', '');
  vi.stubEnv('ADMIN_TEST_JOBS', '1');
  jobDeps.cacheRoot = join(root, 'cache');
  jobDeps.fetch = answer;
  await getRuntime();
});
afterAll(async () => {
  await shut(server);
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  films = [];
  refused = false;
  genres = 200;
  onJobLog = () => {};
  setAccessConfig({ token: null, local: true, secret: SECRET });
});

const command = async (sleep: () => Promise<void> = () => new Promise((done) => setTimeout(done, 5)), args = ['--dir', live, '--day', DAY]) => {
  const lines: string[] = [];
  const error = await freshCommand(args, { sleep, log: (l) => lines.push(l) }).then(() => null, (err: unknown) => err as Error);
  return { lines, error };
};
const lanes = async (ids: string[]) => {
  const { db } = await getRuntime();
  return (await Promise.all(ids.map((id) => db.select({ lane: film.lane }).from(film).where(eq(film.id, id))))).map(([r]) => r?.lane);
};

describe('the refresh on a running server', () => {
  it('starts one job, prints its whole log and ends when it is done', async () => {
    expect(JSON.parse(readFileSync(marker, 'utf8'))).toEqual({ pid: process.pid, port: Number(process.env.PORT) });
    films = ['Q8000001', 'Q8000002'];
    const { lines, error } = await command();
    expect(error).toBeNull();
    const job = currentJob()!;
    expect(job).toMatchObject({ kind: 'fresh-refresh', status: 'done', result: { added: 2, candidates: 2, aboveFloor: 2, derived: true } });
    expect(lines.slice(1)).toEqual(job.log);
    expect(job.log[0]).toMatch(/^backup: cinematch-.*-auto$/);
    expect(lines.at(-1)).toBe(`fresh:refresh ${DAY}: 2 added, 0 added earlier that day, derive done`);
    expect(await lanes(films)).toEqual(['fresh', 'fresh']);
    // A chunk is one transaction, and every request of the server waits for it.
    expect(jobChunk).toBeLessThanOrEqual(10);
  });

  it('a cancel stops between two films, keeps the first whole, and the next run adds the second', async () => {
    films = ['Q8000003', 'Q8000004'];
    // The job itself cancels when the first film is in: a cancel from the poll can come while the second is written, and that film is then kept.
    onJobLog = (line) => {
      if (line.startsWith('fresh: 1/2')) cancelJob(currentJob()!.id);
    };
    const { error } = await command();
    await settled();
    expect(error?.message).toContain('The job on the server was cancelled.');
    expect(error?.message).toContain('To resume: npm run fresh:refresh --');
    const { db } = await getRuntime();
    expect(await lanes(films)).toEqual(['fresh', undefined]);
    expect(await readStep(db, STEP)).toMatchObject({ status: 'running', cursor: { done: 1 } });

    expect((await command()).error).toBeNull();
    expect(currentJob()!.result).toMatchObject({ added: 1, derived: true });
    expect(await lanes(films)).toEqual(['fresh', 'fresh']);
  });

  it('a failed job is an error with its reason and the command to resume', async () => {
    refused = true;
    // Another day, so no recorded answer of an earlier run is used.
    const { error } = await command(undefined, ['--dir', live, '--day', '2024-05-30']);
    expect(error?.message).toContain('WDQS HTTP 400');
    expect(error?.message).toContain(`To resume: npm run fresh:refresh -- --dir ${live} --day 2024-05-30`);
    expect(error).not.toBeInstanceOf(ExitError);
  });

  it('refuses a cut genre answer before a film is added', async () => {
    genres = 199;
    films = ['Q8000005'];
    expect((await command()).error?.message).toContain('the genre closure has 199 genres');
    expect(await lanes(films)).toEqual([undefined]);
  });

  it('names the job that is already running', async () => {
    const headers = { origin: `http://127.0.0.1:${process.env.PORT}`, 'content-type': 'application/json' };
    const res = await fetch(`${headers.origin}/api/admin/jobs`, { method: 'POST', headers, body: JSON.stringify({ kind: 'sleep', params: { seconds: 30 } }) });
    const { job } = (await res.json()) as { job: { id: string } };
    const { error } = await command();
    cancelJob(job.id);
    await settled();
    expect(error?.message).toContain('"Sleep (test)" is running');
    expect(error).not.toBeInstanceOf(ExitError);
  });

  it('exits with 2 and names the setting when the admin is off, and starts no job', async () => {
    const last = currentJob()!.id;
    setAccessConfig({ token: null, local: false, secret: SECRET });
    const { error } = await command();
    expect(error).toMatchObject({ code: 2, message: expect.stringContaining('ADMIN_LOCAL=1') });
    expect(currentJob()!.id).toBe(last);
  });

  it('signs in with ADMIN_TOKEN, and exits with 2 when it is missing or wrong', async () => {
    setAccessConfig({ token: TOKEN, local: false, secret: SECRET });
    vi.stubEnv('ADMIN_TOKEN', '');
    expect((await command()).error).toMatchObject({ code: 2, message: expect.stringContaining('Set ADMIN_TOKEN') });
    vi.stubEnv('ADMIN_TOKEN', 'not-the-token');
    expect((await command()).error).toMatchObject({ code: 2, message: expect.stringContaining('The token is not correct.') });
    vi.stubEnv('ADMIN_TOKEN', TOKEN);
    expect((await command()).error).toBeNull();
  });

  it('refuses a report, which would need the folder itself', async () => {
    expect((await command(undefined, ['--dir', live, '--floor-report'])).error?.message).toContain(`A server (pid ${process.pid}`);
  });
});

describe('the refresh of the new releases on a running server', () => {
  it('runs as a job, and a finished day makes no request until --force', async () => {
    const src = sources(goodRun());
    jobDeps.fetch = src.fetch;
    const lines: string[] = [];
    const releases = (...args: string[]) => releasesCommand(['--dir', live, '--day', RELEASE_DAY, ...args], { sleep: () => new Promise((done) => setTimeout(done, 5)), log: (l) => lines.push(l) });
    const { db } = await getRuntime();
    const rows = async () => JSON.stringify([await db.select().from(newRelease).orderBy(newRelease.id), await readStep(db, RELEASES_STEP)]);
    try {
      await releases();
      expect(currentJob()).toMatchObject({ kind: 'new-releases-refresh', status: 'done', result: { recent: 110, soon: 70 } });
      expect(lines.at(-1)).toContain(`releases:refresh ${RELEASE_DAY}: 110 new releases, 70 coming soon`);
      const once = src.requests.length;
      const stored = await rows();
      await releases();
      expect(currentJob()).toMatchObject({ status: 'done', result: { skipped: true, requests: 0 } });
      expect(src.requests).toHaveLength(once);
      expect(await rows()).toBe(stored);
      await releases('--force');
      expect(src.requests).toHaveLength(2 * once);
      await expect(releases('--report', join(root, 'report.json'))).rejects.toThrow('Stop it for a report');
      jobDeps.fetch = (async () => new Response('', { status: 400 })) as typeof fetch;
      const before = await rows();
      await expect(releases('--force')).rejects.toThrow('HTTP 400');
      expect(await rows()).toBe(before);
    } finally {
      jobDeps.fetch = answer;
    }
  }, 60_000);
});

describe('the refresh without a running server', () => {
  const report = (dir: string) => command(undefined, ['--dir', dir, '--floor-report', '--day', DAY]);

  it('ignores the marker of a process that has ended and opens the folder', async () => {
    const dir = join(root, 'stale');
    const { pid } = spawnSync(process.execPath, ['-e', '']);
    writeFileSync(`${dir}.server.json`, JSON.stringify({ pid, port: Number(process.env.PORT) }));
    const { lines, error } = await report(dir);
    expect(error).toBeNull();
    expect(lines).toEqual([`floor report ${DAY}: 0 stored fresh films, 0 with views`]);
  });

  it('refuses the default folder while a server without a marker answers on the default port', async () => {
    const other = createServer((_, res) => res.writeHead(200).end('{"ok":true}'));
    const before = { cwd: process.cwd(), port: process.env.PORT };
    process.chdir(root);
    vi.stubEnv('PORT', String(await listen(other)));
    vi.stubEnv('DATABASE_URL', '');
    try {
      expect((await command(undefined, ['--floor-report', '--day', DAY])).error?.message).toContain(`A server answers on port ${process.env.PORT}`);
      expect(existsSync(join(root, 'data', 'pglite'))).toBe(false);
      // Another folder is not the one that server opens by default.
      expect((await report(join(root, 'other'))).error).toBeNull();
    } finally {
      process.chdir(before.cwd);
      vi.stubEnv('PORT', before.port);
      vi.stubEnv('DATABASE_URL', `pglite:${live}`);
      await shut(other);
    }
  });

});
