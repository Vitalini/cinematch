import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { newRelease } from '../../../db/schema.ts';
import { readStep, writeStep } from '../../setup-state.ts';
import { DEFAULT_TARGET, setup, STEPS } from '../../setup.ts';
import { fileHash, readTagFile } from '../../axes/tagfile.ts';
import { listHash } from '../../wikidata/extra.ts';
import { byViews, refreshReleases, releasesCommand, type RefreshOptions } from '../refresh.ts';
import { STEP } from '../window.ts';
import { DAY, daily, goodRun, sources, type Made } from './sources.ts';

const NEXT = '2026-12-25';
const WEEK_LATER = '2026-12-31';

let h: DbHandle;
let dir: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'releases-'));
  h = await openDb('memory:');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await h.close();
  rmSync(dir, { recursive: true, force: true });
});

type Source = Pick<ReturnType<typeof sources>, 'fetch' | 'requests'>;
const refresh = (from: Made[] | Source, opts: Partial<RefreshOptions> = {}) =>
  refreshReleases(h.db, { day: DAY, cacheDir: join(dir, 'cache'), fetch: (Array.isArray(from) ? sources(from) : from).fetch, sleep: async () => {}, ...opts });
const row = async (id: string) => (await h.db.select().from(newRelease).where(eq(newRelease.id, id)))[0];
const state = async () => JSON.stringify([await h.db.select().from(newRelease).orderBy(newRelease.id), await readStep(h.db, STEP)]);
const edited = (id: string, change: Partial<Made>, films = goodRun()) => films.map((f) => (f.id === id ? { ...f, ...change } : f));
/** Every film with counts to `last`. */
const countedTo = (last: string) => goodRun().map((f, i) => ({ ...f, views: daily(1000 - i, last) }));

describe('the views of the lists', () => {
  it.each([
    [40, '2026-12-22'],
    [99, '2026-12-23'],
  ])('with counts for %i%% of the films on the last day, the week of every film ends on %s', async (share, last) => {
    const films = goodRun().map((f, i) => (i < 1.8 * share ? f : { ...f, views: { ...f.views, '2026-12-23': null } }));
    expect((await refresh(films)).viewsThrough).toBe(last);
    const rows = await h.db.select().from(newRelease);
    expect(new Set(rows.map((r) => r.viewsThrough))).toEqual(new Set([last]));
    expect((await row('Q1000'))!.views7d).toBe(7000);
    expect((await readStep(h.db, STEP))!.counts).toMatchObject({ day: DAY, recent: 110, soon: 70, infobox: 180, wikidata: 90, views_through: last });
  });

  it('keeps the earlier views and takes the new days when the counts are 5 days old, and the day stays open', async () => {
    await refresh(countedTo('2026-12-23'));
    const late = { ...sources(edited('Q1001', { released: '{{Film date|2026|12|5|Spain}}', dates: [] }, countedTo('2026-12-20'))) };
    const lines: string[] = [];
    expect((await refresh(late, { day: NEXT, log: (l) => lines.push(l) })).viewsThrough).toBeNull();
    expect(await row('Q1001')).toMatchObject({ releaseDate: '2026-12-05', views7d: 6993, viewsThrough: '2026-12-23' });
    expect(lines.join('\n')).toContain('the earlier views stay');
    expect(await readStep(h.db, STEP)).toMatchObject({ status: 'pending', counts: { day: NEXT, views_through: '2026-12-23' } });

    expect(await refresh(countedTo('2026-12-24'), { day: NEXT })).toMatchObject({ skipped: false, viewsThrough: '2026-12-24' });
    expect((await readStep(h.db, STEP))!.status).toBe('done');
  });

  it('stores a film without a count as unknown, and it comes last', async () => {
    await refresh(edited('Q1000', { views: {} }));
    const rows = (await h.db.select().from(newRelease)).sort(byViews);
    expect(rows.at(-1)).toMatchObject({ id: 'Q1000', views7d: null });
    expect(rows[0]!.id).toBe('Q1001');
  });

  it('keeps the earlier views of one film without a count, so it stays among the first 100', async () => {
    await refresh(goodRun());
    await refresh(edited('Q1000', { views: {} }, countedTo('2026-12-24')), { day: NEXT });
    expect(await row('Q1000')).toMatchObject({ views7d: 7000, viewsThrough: '2026-12-23' });
    expect(await row('Q1001')).toMatchObject({ views7d: 6993, viewsThrough: '2026-12-24' });
  });

  it('breaks a tie by the numeric id', () => {
    expect([{ id: 'Q1000', views7d: 5 }, { id: 'Q999', views7d: 5 }, { id: 'Q1', views7d: null }, { id: 'Q5', views7d: 0 }].sort(byViews).map((f) => f.id)).toEqual(['Q999', 'Q1000', 'Q5', 'Q1']);
  });
});

describe('the first day in "New releases"', () => {
  it('is set for the first 100 only, and stays when a film leaves them and returns', async () => {
    await refresh(goodRun());
    const first = (await row('Q1000'))!.firstListedAt;
    expect(first).toBeInstanceOf(Date);
    expect((await row('Q1099'))!.firstListedAt).not.toBeNull();
    expect((await row('Q1100'))!.firstListedAt).toBeNull();
    expect((await row('Q1110'))!.firstListedAt).toBeNull();

    await refresh(edited('Q1000', { views: daily(1) }, countedTo('2026-12-24')), { day: NEXT });
    expect((await row('Q1100'))!.firstListedAt).not.toBeNull();
    await refresh(countedTo('2026-12-30'), { day: WEEK_LATER });
    expect((await row('Q1000'))!.firstListedAt).toEqual(first);
  });

  it('stays while a good run does not return the film, which keeps its row of the earlier run', async () => {
    await refresh(goodRun());
    const before = (await row('Q1000'))!;
    await refresh(countedTo('2026-12-24').slice(1), { day: NEXT });
    expect(await row('Q1000')).toEqual(before);
    expect((await row('Q1001'))!.refreshedAt.getTime()).toBeGreaterThan(before.refreshedAt.getTime());
    await refresh(countedTo('2026-12-30'), { day: WEEK_LATER });
    const back = (await row('Q1000'))!;
    expect(back.firstListedAt).toEqual(before.firstListedAt);
    expect(back.refreshedAt).toEqual((await row('Q1001'))!.refreshedAt);
  });

  it('is cleared when the release moves to the future', async () => {
    await refresh(goodRun());
    await refresh(edited('Q1000', { released: '{{Film date|2027|2|12|United States}}', dates: [] }, countedTo('2026-12-24')), { day: NEXT });
    expect(await row('Q1000')).toMatchObject({ releaseDate: '2027-02-12', firstListedAt: null });
  });

  it('goes with the row when the release day leaves the windows', async () => {
    await refresh(edited('Q1000', { released: '{{Film date|2026|10|29|United States}}', dates: [] }));
    expect(await row('Q1000')).toBeDefined();
    await refresh(countedTo('2026-12-24').slice(1), { day: NEXT });
    expect(await row('Q1000')).toBeUndefined();
  });
});

describe('a run with too little', () => {
  const ago = (n: number) => goodRun().slice(n);
  const undated = (f: Made): Made => ({ ...f, dates: undefined });

  it.each<[string, Made[], string]>([
    ['no film that came out', ago(110), 'Only 0 films in "New releases"'],
    ['99 films that came out', ago(11), 'Only 99 films in "New releases", and a good run has at least 131'],
    ['40 films to come', goodRun().slice(0, 150), 'Only 40 films in "Coming soon"'],
    ['no film dated by Wikidata', [...goodRun(), ...goodRun().slice(0, 40).map((f, i) => ({ ...f, id: `Q${5000 + i}`, title: `More ${i}` }))].map(undated), 'Only 0 films dated by Wikidata'],
    ['no film dated by the infobox', [...goodRun(), ...goodRun().slice(0, 40).map((f, i) => ({ ...f, id: `Q${5000 + i}`, title: `More ${i}` }))].map((f, i) => ({ ...f, released: '', dates: [[i < 110 || i >= 180 ? '2026-12-04' : '2027-01-15', 'US'] as [string, string]] })), 'Only 0 films dated by the infobox'],
  ])('stops on %s and changes nothing', async (_, films, message) => {
    await refresh(goodRun());
    await writeStep(h.db, STEP, 'done', { counts: { day: '2026-12-23', recent: 262, soon: 118, infobox: 364, wikidata: 123, views_through: '2026-12-22' } });
    if (!message.includes('131')) await writeStep(h.db, STEP, 'done', { counts: { day: '2026-12-23', recent: 110, soon: 70, infobox: 180, wikidata: 90, views_through: '2026-12-22' } });
    const before = await state();
    await expect(refresh(films)).rejects.toThrow(message);
    expect(await state()).toBe(before);
  });

  it('asks the sources again after a refused run', async () => {
    await expect(refresh(goodRun().map(undated))).rejects.toThrow('Only 0 films dated by Wikidata');
    expect(await refresh(goodRun())).toMatchObject({ recent: 110, soon: 70 });
  });

  it('stops when under 90% of the release fields give a date', async () => {
    const unread = Array.from({ length: 45 }, (_, i): Made => ({ id: `Q${6000 + i}`, title: `Unread ${i}`, released: '04/12/2026' }));
    await expect(refresh([...goodRun(), ...unread])).rejects.toThrow('Only 180 of 225 release fields give a date');
    expect(await h.db.select().from(newRelease)).toEqual([]);
    expect(await readStep(h.db, STEP)).toBeNull();
  });

  it('asks half of a small last good run from the sources, and their least number on a first run', async () => {
    const few = goodRun().map((f, i) => (i < 60 ? f : undated(f)));
    await expect(refresh(few)).rejects.toThrow('Only 30 films dated by Wikidata, and a good run has at least 40');
    await writeStep(h.db, STEP, 'done', { counts: { day: '2026-12-23', recent: 110, soon: 70, infobox: 180, wikidata: 58, views_through: '2026-12-22' } });
    expect((await refresh(few)).recent).toBe(110);
  });
});

describe('a failed run', () => {
  it('leaves the lists and the record as they were when the last request fails or pages are missing', async () => {
    await refresh(goodRun());
    const before = await state();
    const src = sources(countedTo('2026-12-24'));
    const lastFails = { ...src, fetch: (async (input: string, init?: RequestInit) => (String(input).includes('Made+179') && String(input).includes('pageviews') ? new Response('', { status: 400 }) : src.fetch(input, init))) as typeof fetch };
    await expect(refresh(lastFails, { day: NEXT })).rejects.toThrow();
    expect(await state()).toBe(before);
    await expect(refresh(sources(countedTo('2026-12-24'), (pages) => (pages.length > 3 ? pages.slice(3) : pages)), { day: NEXT, force: true })).rejects.toThrow('no page record');
    expect(await state()).toBe(before);
  });

  it('keeps its answers for the next run, and a good run removes them', async () => {
    const cache = join(dir, 'cache');
    const src = sources(goodRun());
    let stop = true;
    const cut = { ...src, fetch: (async (input: string, init?: RequestInit) => (stop && String(input).includes('pageviews') ? new Response('', { status: 400 }) : src.fetch(input, init))) as typeof fetch };
    await expect(refresh(cut)).rejects.toThrow();
    expect(existsSync(cache)).toBe(true);
    stop = false;
    const asked = src.requests.length;
    await refresh(cut);
    expect(src.requests.slice(asked).every((r) => r.includes('pageviews'))).toBe(true);
    expect(existsSync(cache)).toBe(false);
  });
});

describe('the command and the setup', () => {
  const lines: string[] = [];
  const command = (src: Source, ...args: string[]) => releasesCommand(['--dir', join(dir, 'pglite'), '--day', DAY, ...args], { fetch: src.fetch, sleep: async () => {}, log: (l) => lines.push(l) });

  it('does nothing on a finished day, runs again with --force, and writes the report', async () => {
    vi.stubEnv('CINEMATCH_CACHE_ROOT', join(dir, 'root'));
    const src = sources(goodRun());
    await command(src);
    const once = src.requests.length;
    expect(once).toBeGreaterThan(0);
    const report = join(dir, 'report.json');
    await command(src, '--report', report);
    expect(src.requests).toHaveLength(once);
    expect(lines.join('\n')).toContain('finished before, nothing to do');
    const written = JSON.parse(readFileSync(report, 'utf8'));
    expect(written).toMatchObject({ asOf: DAY, counts: { recent: 110, soon: 70 } });
    expect(written.films).toHaveLength(170);
    expect(written.films[0]).toMatchObject({ list: 'now', id: 'Q1000', views7d: 7000, releases: [{ day: '2026-12-04', source: 'infobox', revision: 7 }, { source: 'wikidata', revision: 9 }] });
    await command(src, '--force');
    expect(src.requests).toHaveLength(2 * once);
  }, 60_000);

  it('a setup without a network ends well, with one line about the lists', async () => {
    const url = `pglite:${join(dir, 'ready')}`;
    vi.stubEnv('CINEMATCH_CACHE_ROOT', join(dir, 'root'));
    vi.stubEnv('DATABASE_URL', url);
    // Every step of the catalogue is done, so the lists are the only work left.
    const text = readTagFile();
    const ready = await openDb(url);
    for (const step of STEPS) await writeStep(ready.db, step.name, 'done', { counts: { target: DEFAULT_TARGET, list: listHash(), file: text == null ? 'none' : fileHash(text) } });
    await ready.close();
    const printed: string[] = [];
    const print = vi.spyOn(console, 'log').mockImplementation((l) => void printed.push(l));
    try {
      await setup([], { fetch: () => Promise.reject(new Error('no network')), sleep: async () => {} });
    } finally {
      print.mockRestore();
    }
    expect(printed.filter((l) => !l.includes('done, skipped') && !l.startsWith('setup: total'))).toEqual([expect.stringMatching(/^new-releases: not refreshed \(.+\); run npm run releases:refresh later$/)]);
    const after = await openDb(url);
    expect(await readStep(after.db, STEP)).toBeNull();
    await after.close();
  }, 60_000);

  it('refuses a day that is no date', async () => {
    await expect(releasesCommand(['--day', '2026-13-01'])).rejects.toThrow('--day takes a date');
  });
});
