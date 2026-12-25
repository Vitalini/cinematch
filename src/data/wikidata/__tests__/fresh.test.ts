import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc, eq, inArray } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixtureCatalog } from '../../../db/fixture-catalog.ts';
import { loadFixture, readFixture } from '../../../db/load-fixture.ts';
import { film, filmMood } from '../../../db/schema.ts';
import { parseTagFile, readTagFile } from '../../axes/tagfile.ts';
import { EMBEDDING_DIM, type Embedder } from '../../embed/model.ts';
import { readStep } from '../../setup-state.ts';
import { createWikipediaClient } from '../../wikipedia/client.ts';
import { createViewsClient } from '../../wikipedia/views.ts';
import { createWikidataClient, type Row } from '../client.ts';
import { coverageReport, DAILY_CAP, floorReport, freshCommand, refreshFresh, STEP, type RefreshOptions } from '../fresh.ts';
import { GENRE_ROOTS } from '../genres.ts';

const DAY = '2024-06-01';
const LAST_DAY = '2024-05-31';
const FLOOR = 1000;
/** The one fixture film that is fresh on DAY. */
const PERFECT_DAYS = 'Q117663112';
const FAST_X = 'Q31271369';
const KERALA_STORY = 'Q115805854';

/** Wikidata's answer for the releases of one month and the month's most viewed articles, both trimmed. */
const recorded = JSON.parse(readFileSync(new URL('./fixtures/fresh-recorded.json', import.meta.url), 'utf8')) as { released: Row[]; top: unknown };

interface Article {
  id: string;
  title: string;
  /** Release dates with Wikidata's precision: 9 year, 10 month, 11 day. */
  dates: Array<[date: string, precision: number]>;
  runtime?: number;
  label?: string;
  views?: number;
  /** Wikidata items of the original languages, in the order of the answer. */
  languages?: string[];
}

const made = (n: number, over: Partial<Article> = {}): Article => ({ id: `Q${8_000_000 + n}`, title: `Made Film ${n}`, dates: [['2023-08-10', 11]], runtime: 100, label: `Made Film ${n}`, views: FLOOR + n, ...over });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const has = (q: string, id: string) => q.includes(`wd:${id} `);

/** Wikidata, the English Wikipedia and the top list for the given films. A query that `refuse` names gets HTTP 429. */
function network(films: Article[], refuse: (q: string) => boolean = () => false) {
  const queries: string[] = [];
  const answer = (q: string): Row[] => {
    const named = films.filter((f) => has(q, f.id));
    const dated = (f: Article): Row[] => f.dates.map(([date, precision]) => ({ film: f.id, date: `${date}T00:00:00Z`, precision: String(precision) }));
    const month = /\?any >= "(.{10}).*\?any < "(.{10})/.exec(q);
    if (month) {
      const [, from, to] = month as unknown as [string, string, string];
      return films
        .filter((f) => f.dates.some(([d]) => d >= from && d < to))
        .flatMap((f) => dated(f).map((r) => ({ ...r, title: f.title, ...(f.runtime && { dur: String(f.runtime) }), ...(f.label && { label: f.label }) })));
    }
    if (q.includes('SELECT DISTINCT ?film ?date ?precision')) return named.flatMap(dated);
    if (q.includes('VALUES ?root')) return Array.from({ length: 200 }, (_, i) => ({ genre: `Q${7_000_000 + i}`, root: GENRE_ROOTS.action[0]! }));
    if (q.includes('wikibase:sitelinks ?sl')) return named.map((f) => ({ film: f.id, sl: '5', title: f.title, dur: String(f.runtime) }));
    if (q.includes('p:P495')) return named.flatMap((f) => (f.languages ?? []).map((value) => ({ film: f.id, kind: 'language', value })));
    if (q.includes('?firstDate')) return named.map((f) => ({ film: f.id, labelEn: f.label!, firstDate: `${f.dates.map(([d]) => d).sort()[0]}T00:00:00Z` }));
    return [];
  };
  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === 'query.wikidata.org') {
      const q = new URLSearchParams(String(init?.body)).get('query')!;
      queries.push(q);
      if (refuse(q)) return json({}, 429);
      return json({ results: { bindings: answer(q).map((r) => Object.fromEntries(Object.entries(r).map(([k, value]) => [k, { value }]))) } });
    }
    if (url.href.startsWith('https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/2023/06/all-days')) return json(recorded.top);
    if (url.hostname !== 'en.wikipedia.org') throw new Error(`unexpected request: ${url.href}`);
    const byTitle = new Map(films.map((f) => [f.title, f]));
    const pages = url.searchParams.get('titles')!.split('|').map((title) => {
      if (url.searchParams.get('prop') !== 'pageviews') return { title, extract: `${title} is a film about a long journey. `.repeat(12), lastrevid: 1 };
      const views = byTitle.get(title)?.views;
      return { title, pageviews: { [LAST_DAY]: views ?? null } };
    });
    return json({ query: { pages } });
  };
  return { fetch: fetchStub as typeof fetch, queries };
}

const embedder: Embedder = {
  model: 'fake',
  dim: EMBEDDING_DIM,
  embed: async (texts) =>
    texts.map((text) => {
      const v = new Float32Array(EMBEDDING_DIM);
      for (let i = 0; i < text.length; i++) v[(text.charCodeAt(i) * 7 + i) % EMBEDDING_DIM]! += 1;
      const norm = Math.hypot(...v);
      return v.map((x) => x / norm);
    }),
};

const sleep = async () => {};
const sources = (net: { fetch: typeof fetch }): RefreshOptions => ({
  day: DAY,
  floor: FLOOR,
  wikidata: createWikidataClient({ fetch: net.fetch, sleep }),
  views: createViewsClient({ fetch: net.fetch, sleep }),
  wikipedia: createWikipediaClient({ fetch: net.fetch, sleep }),
  embedder,
});

describe('the refresh', () => {
  let h: DbHandle;
  beforeEach(async () => {
    h = await openDb('memory:');
  });
  afterEach(async () => {
    await h.close();
  });
  const refresh = (net: { fetch: typeof fetch }, over: Partial<RefreshOptions> = {}) => refreshFresh(h.db, { ...sources(net), ...over });
  const ids = async () => (await h.db.select({ id: film.id }).from(film).orderBy(asc(film.id))).map((r) => r.id);
  const stored = async (id: string) => (await h.db.select().from(film).where(eq(film.id, id)))[0];

  it('adds a film at the floor with its lane, views and day, and refuses the others', async () => {
    const enters = made(1, { views: FLOOR });
    const net = network([
      enters,
      made(2, { views: FLOOR - 1 }),
      made(3, { dates: [['2021-09-01', 11], ['2023-08-10', 11]] }),
      made(4, { runtime: 59 }),
      made(5, { runtime: undefined }),
      made(6, { label: undefined }),
      made(7, { views: undefined }),
    ]);
    expect(await refresh(net)).toMatchObject({ added: 1, candidates: 3, aboveFloor: 1, derived: true });
    expect(await ids()).toEqual([enters.id]);
    expect(await stored(enters.id)).toMatchObject({ lane: 'fresh', views30d: FLOOR, viewsDay: LAST_DAY, addedAt: new Date('2024-06-01T00:00:00Z'), releaseDate: '2023-08-10' });
  });

  it('stores both original languages of an added film, whichever comes first', async () => {
    const [english, french] = ['Q1860', 'Q150'];
    await refresh(network([made(1, { languages: [english!, french!] }), made(2, { languages: [french!, english!] })]));
    for (const n of [1, 2]) expect(await stored(made(n).id)).toMatchObject({ countryCodes: [], languageCodes: ['en', 'fr'] });
  });

  it('uses the measured floor when none is given', async () => {
    const net = network([made(1, { views: 53_999 }), made(2, { views: 54_000 })]);
    expect(await refresh(net, { floor: undefined })).toMatchObject({ added: 1, aboveFloor: 1 });
    expect(await stored(made(2).id)).toMatchObject({ lane: 'fresh' });
  });

  it('adds the 300 most viewed of 301 films, and a second run on the same day adds 0 and does not derive', async () => {
    const net = network(Array.from({ length: DAILY_CAP + 1 }, (_, i) => made(i)));
    expect(await refresh(net)).toMatchObject({ added: DAILY_CAP, aboveFloor: DAILY_CAP + 1, derived: true });
    expect(await stored(made(0).id)).toBeUndefined();
    expect(await refresh(net)).toMatchObject({ added: 0, addedEarlier: DAILY_CAP, derived: false });
    expect(await ids()).toHaveLength(DAILY_CAP);
  }, 120_000);

  it('a run stopped after 100 films adds at most 200 more on the same day', async () => {
    const net = network(Array.from({ length: DAILY_CAP + 20 }, (_, i) => made(i)));
    const stopAt100 = async () => {
      if ((await h.db.$count(film)) >= 100) throw new Error('cancelled');
    };
    await expect(refresh(net, { between: stopAt100 })).rejects.toThrow('cancelled');
    expect(await ids()).toHaveLength(100);
    expect(await refresh(net)).toMatchObject({ added: 200, addedEarlier: 100 });
  }, 120_000);

  it('keeps the first chunk when the second is refused, and the next run goes on from there', async () => {
    const films = [made(3), made(2), made(1)];
    const refused = network(films, (q) => q.includes('wikibase:sitelinks ?sl') && has(q, made(1).id));
    await expect(refresh(refused, { chunk: 2 })).rejects.toThrow('WDQS returned 429 three times in a row');
    expect(await ids()).toEqual([made(2).id, made(3).id]);
    expect(await readStep(h.db, STEP)).toMatchObject({ status: 'running', cursor: { done: 2 } });
    expect(await readStep(h.db, 'extra')).toBeNull();

    const net = network(films);
    expect(await refresh(net, { chunk: 2 })).toMatchObject({ added: 1, addedEarlier: 2, derived: true });
    expect(net.queries.filter((q) => q.includes('?firstDate')).every((q) => !has(q, made(2).id))).toBe(true);
  });

  it('derives on the next run when the last one stopped between its last chunk and derive', async () => {
    const net = network([made(1)]);
    const stopAfterAdd = async () => {
      if ((await h.db.$count(film)) > 0) throw new Error('cancelled');
    };
    await expect(refresh(net, { between: stopAfterAdd })).rejects.toThrow('cancelled');
    expect(await refresh(net)).toMatchObject({ added: 0, derived: true });
    expect(await refresh(net)).toMatchObject({ added: 0, derived: false });
  });

  it('gives a film of the main build its views and keeps its lane null', async () => {
    await loadFixture(h.db, readFixture().filter((f) => f.id === PERFECT_DAYS));
    const title = (await stored(PERFECT_DAYS))!.enwikiTitle!;
    const net = network([made(0, { id: PERFECT_DAYS, title, dates: [['2023-05-25', 11]], views: 5 })]);
    expect(await refresh(net)).toMatchObject({ added: 0, withViews: 1, withoutViews: 0, derived: false });
    expect(await stored(PERFECT_DAYS)).toMatchObject({ lane: null, views30d: 5, viewsDay: LAST_DAY, addedAt: null });
  });

  it('replaces a stored 1 January by the precise date of the same year only', async () => {
    const base = readFixture().find((f) => f.id === PERFECT_DAYS)!;
    const same = made(1, { dates: [['2023-01-01', 9], ['2023-09-01', 11], ['2023-10-01', 10]] });
    const other = made(2, { dates: [['2023-01-01', 9], ['2024-02-01', 11]] });
    await loadFixture(h.db, [same, other].map((f) => ({ ...base, id: f.id, enwiki_title: f.title, release_date: '2023-01-01' })));
    expect(await refresh(network([same, other]))).toMatchObject({ redated: 1, withViews: 1 });
    expect((await stored(same.id))!.releaseDate).toBe('2023-09-01');
    expect(await stored(other.id)).toMatchObject({ releaseDate: '2023-01-01', views30d: null });
  });

  it('gives an added film its row of the committed tag file', async () => {
    const tag = parseTagFile(readTagFile()!).find((t) => t.id === FAST_X)!;
    await refresh(network([made(0, { id: FAST_X })]));
    const [mood] = await h.db.select().from(filmMood).where(eq(filmMood.filmId, FAST_X));
    expect(mood).toMatchObject({ tone: tag.t, pace: tag.p });
  });

  it('names the refresh day in every query, so another day asks again', async () => {
    const net = network([]);
    await refresh(net);
    expect(net.queries.length).toBeGreaterThan(0);
    expect(net.queries.every((q) => q.startsWith(`# refresh day ${DAY}\n`))).toBe(true);
  });

  it('reports the spread of views without a title and without writing', async () => {
    const base = readFixture().find((f) => f.id === PERFECT_DAYS)!;
    const films = [100, 2400, 9000].map((views, i) => made(i, { views, dates: [['2023-01-01', 9], ['2023-09-01', 11]] }));
    await loadFixture(h.db, films.map((f) => ({ ...base, id: f.id, enwiki_title: f.title, release_date: '2023-01-01' })));
    const before = await h.db.select().from(film).orderBy(film.id);
    const report = (await floorReport(h.db, sources(network(films)))).join('\n');
    expect(report).toContain('3 stored fresh films, 3 with views');
    expect(report).toContain('median 2400');
    expect(report).toContain('median to the nearest 1,000: 2000');
    expect(report).not.toContain('Made Film');
    expect(await h.db.select().from(film).orderBy(film.id)).toEqual(before);
  });

  it('names the missing fresh films of a recorded top list with the reason', async () => {
    const films = [...new Set(recorded.released.map((r) => r.film!))].map((id): Article => {
      const rows = recorded.released.filter((r) => r.film === id);
      return {
        id,
        title: rows[0]!.title!,
        dates: rows.map((r) => [r.date!.slice(0, 10), Number(r.precision)]),
        runtime: rows[0]!.dur ? Number(rows[0]!.dur) : undefined,
        label: rows[0]!.label,
        views: id === FAST_X ? 50_000 : 10,
      };
    });
    const lines = await coverageReport(h.db, '2023-06', sources(network(films)));
    expect(lines[0]).toBe('coverage 2023-06: 5 fresh films among the most viewed articles, 5 missing');
    expect(lines[1]).toBe(`missing: Fast X (${FAST_X}): 50000 views, not added yet`);
    expect(lines).toContain(`missing: The Kerala Story (${KERALA_STORY}): no runtime on Wikidata`);
    expect(lines).toContain('missing: Kandahar (2023 film) (Q111940088): 10 views, below 1000');
    expect(await ids()).toEqual([]);
  });
});

describe('the command', () => {
  let root: string;
  let dir: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'cinematch-fresh-'));
    dir = join(root, 'catalogue');
    vi.stubEnv('CINEMATCH_CACHE_ROOT', join(root, 'cache'));
    const { db, close } = await openDb(`pglite:${dir}`);
    await loadFixtureCatalog(db);
    await close();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });
  const run = async (net: { fetch: typeof fetch }, ...args: string[]) => {
    const lines: string[] = [];
    await freshCommand(['--dir', dir, '--day', DAY, ...args], { fetch: net.fetch, sleep, embedder, floor: FLOOR, log: (l) => lines.push(l) });
    return lines;
  };
  const catalogue = async () => {
    const { db, close } = await openDb(`pglite:${dir}`);
    const rows = await db.select({ id: film.id, lane: film.lane }).from(film).where(inArray(film.id, [PERFECT_DAYS, made(1).id]));
    const total = await db.$count(film);
    await close();
    return { total, lanes: Object.fromEntries(rows.map((r) => [r.id, r.lane])) };
  };

  it('adds the films to the catalogue of the folder; the second run adds 0', async () => {
    const { total } = await catalogue();
    const perfectDays = made(0, { id: PERFECT_DAYS, title: readFixture().find((f) => f.id === PERFECT_DAYS)!.enwiki_title!, dates: [['2023-05-25', 11]] });
    const net = network([perfectDays, made(1), made(2, { views: 1 })]);
    const first = await run(net);
    expect(first).toContain('fresh: 1 stored fresh films with views, 0 without a record, 0 with a more precise date');
    expect(first.at(-1)).toContain('1 added, 0 added earlier that day, derive done');
    expect(await catalogue()).toEqual({ total: total + 1, lanes: { [PERFECT_DAYS]: null, [made(1).id]: 'fresh' } });
    expect((await run(net)).at(-1)).toContain('0 added, 1 added earlier that day, derive skipped');
    expect((await catalogue()).total).toBe(total + 1);
  }, 120_000);

  it('a refused query changes no film and names the service and the command to resume', async () => {
    const before = await catalogue();
    const net = network([made(1)], (q) => q.includes('%released'));
    const stopped = run(net);
    await expect(stopped).rejects.toThrow('WDQS returned 429 three times in a row');
    await expect(stopped).rejects.toThrow(`npm run fresh:refresh -- --dir ${dir} --day ${DAY}`);
    expect(await catalogue()).toEqual(before);
  }, 120_000);

  it('refuses a day and a month that are none', async () => {
    await expect(freshCommand(['--day', '2024-02-30'])).rejects.toThrow('--day takes a date');
    await expect(freshCommand(['--coverage-report', '2024-13'])).rejects.toThrow('--coverage-report takes a month');
  });
});
