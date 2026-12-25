import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fromRoot } from '../../../paths.ts';
import { fixtureFetch, type FixtureEntry } from '../../fixture-fetch.ts';
import { RateLimitError } from '../../wikidata/client.ts';
import { createViewsClient } from '../views.ts';

/** Seven recorded answers of one 50-title query on 2026-12-22, each with the counts of a few titles. */
const RECORDED = JSON.parse(readFileSync(fromRoot('e2e', 'fixtures', 'article-views.json'), 'utf8')) as FixtureEntry[];
const TITLES = new URL(RECORDED[0]!.url).searchParams.get('titles')!.split('|');
const TODAY = '2026-12-22';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tempCache(): string {
  const dir = mkdtempSync(join(tmpdir(), 'views-'));
  dirs.push(dir);
  return dir;
}

type Page = { title: string; missing?: boolean; pageviews?: Record<string, number | null> };
const answer = (pages: Page[]) => new Response(JSON.stringify({ batchcomplete: true, query: { pages } }));

/** A client over the given answers in turn; it records the requested titles and the waits. */
function scripted(answers: Array<() => Response>, cacheDir: string | null = null) {
  const requests: string[][] = [];
  const waits: number[] = [];
  const client = createViewsClient({
    cacheDir,
    userAgent: 'test',
    sleep: async (ms) => void waits.push(ms),
    fetch: (async (url: string) => {
      requests.push(new URL(url).searchParams.get('titles')!.split('|'));
      const next = answers[requests.length - 1];
      if (!next) throw new Error('unexpected request');
      return next();
    }) as typeof fetch,
  });
  return { client, requests, waits };
}

describe('article views client', () => {
  it('sums fifty titles over the continued answers, through redirects and normalised titles', async () => {
    const client = createViewsClient({ fetch: fixtureFetch(RECORDED), userAgent: 'test', maxRetries: 0 });
    const views = await client.views(TITLES, TODAY);
    expect(client.stats.requests).toBe(7);
    expect([...views.keys()]).toEqual(TITLES);
    expect([...views.values()].filter((v) => v.views !== null && v.day === '2026-12-21')).toHaveLength(49);
    expect(views.get('Star Wars (1977 film)')).toEqual({ views: 112_170, day: '2026-12-21' });
    expect(views.get('perfect Days')).toEqual({ views: 30_973, day: '2026-12-21' });
    // Two of its days have no count.
    expect(views.get('The Master Detective (1933 film)')).toEqual({ views: 22, day: '2026-12-21' });
    expect(views.get('No Such Film Article')).toEqual({ views: null, day: null });
  });

  it('counts a null day as 0 and names the last day that has counts', async () => {
    const pages: Page[] = [
      { title: 'A', pageviews: { '2026-12-19': 5, '2026-12-20': 7, '2026-12-21': null } },
      { title: 'B', pageviews: { '2026-12-19': 3, '2026-12-20': null, '2026-12-21': null } },
    ];
    const { client } = scripted([() => answer(pages), () => answer([{ title: 'C', pageviews: { '2026-12-19': 1, '2026-12-20': 2 } }])]);
    expect([...(await client.views(['A', 'B'], TODAY))]).toEqual([
      ['A', { views: 12, day: '2026-12-20' }],
      ['B', { views: 3, day: '2026-12-20' }],
    ]);
    expect((await client.views(['C'], TODAY)).get('C')).toEqual({ views: 3, day: '2026-12-20' });
  });

  it('leaves out days after the end day', async () => {
    const { client } = scripted([() => answer([{ title: 'A', pageviews: { '2026-12-21': 4, '2026-12-22': 9 } }])]);
    expect((await client.views(['A'], TODAY)).get('A')).toEqual({ views: 4, day: '2026-12-21' });
  });

  it('gives the counts by day over the continued answers, and nothing added up', async () => {
    const client = createViewsClient({ fetch: fixtureFetch(RECORDED), userAgent: 'test', maxRetries: 0 });
    const byDay = await client.viewsByDay(TITLES, TODAY, 30);
    expect([...byDay.keys()]).toEqual(TITLES);
    const starWars = Object.entries(byDay.get('Star Wars (1977 film)')!);
    expect(starWars.at(-1)![0]).toBe('2026-12-21');
    expect(starWars.reduce((sum, [, n]) => sum + n, 0)).toBe(112_170);
    expect(byDay.get('No Such Film Article')).toEqual({});
  });

  it('leaves out a day without a count, and stops on an answer without the record of a title', async () => {
    const { client } = scripted([() => answer([{ title: 'A', pageviews: { '2026-12-20': 7, '2026-12-21': null, '2026-12-22': 9 } }]), () => answer([])]);
    expect((await client.viewsByDay(['A'], TODAY, 12)).get('A')).toEqual({ '2026-12-20': 7 });
    await expect(client.viewsByDay(['B'], TODAY, 12)).rejects.toThrow('no page record for the views of "B"');
  });

  it('keeps the counts by day apart from the sums in the cache', async () => {
    const dir = tempCache();
    const { client, requests } = scripted([() => answer([{ title: 'A', pageviews: { '2026-12-21': 4 } }]), () => answer([{ title: 'A', pageviews: { '2026-12-21': 4 } }])], dir);
    await client.viewsByDay(['A'], TODAY, 12);
    expect((await client.views(['A'], TODAY)).get('A')).toEqual({ views: 4, day: '2026-12-21' });
    await client.viewsByDay(['A'], TODAY, 12);
    expect(requests).toHaveLength(2);
    // The key of the sums: a cache from an earlier version still answers.
    const key = createHash('sha256').update('{"title":"A","endDay":"2026-12-21"}').digest('hex').slice(0, 24);
    expect(JSON.parse(readFileSync(join(dir, `${key}.json`), 'utf8'))).toEqual({ views: 4, day: '2026-12-21' });
  });

  it('waits as long as Retry-After says and stops after three refusals in a row', async () => {
    const refusal = () => new Response('', { status: 429, headers: { 'retry-after': '7' } });
    const once = scripted([refusal, () => answer([{ title: 'A', pageviews: { '2026-12-21': 4 } }])]);
    expect((await once.client.views(['A'], TODAY)).get('A')!.views).toBe(4);
    expect(once.waits).toEqual([7000]);

    const refused = scripted([refusal, refusal, refusal]);
    await expect(refused.client.views(['A'], TODAY)).rejects.toThrow(RateLimitError);
    expect(refused.requests).toHaveLength(3);
  });

  it('answers another batch of known titles from the cache, and asks again for a new end day', async () => {
    const dir = tempCache();
    const page = (title: string, n: number): Page => ({ title, pageviews: { '2026-12-21': n } });
    await scripted([() => answer([page('A', 1), page('B', 2), { title: 'Gone', missing: true }])], dir).client.views(['A', 'B', 'Gone'], TODAY);

    const { client, requests } = scripted([() => answer([page('A', 1), page('C', 3)])], dir);
    expect([...(await client.views(['Gone', 'B'], TODAY)).values()].map((v) => v.views)).toEqual([null, 2]);
    expect(requests).toEqual([]);
    await client.views(['A', 'C'], '2026-12-23');
    expect(requests).toEqual([['A', 'C']]);
  });

  it('does not remember a page the API gave no counts for', async () => {
    const dir = tempCache();
    const first = scripted([() => answer([{ title: 'A' }])], dir);
    expect((await first.client.views(['A'], TODAY)).get('A')).toEqual({ views: null, day: null });
    const second = scripted([() => answer([{ title: 'A', pageviews: { '2026-12-21': 4 } }])], dir);
    expect((await second.client.views(['A'], TODAY)).get('A')!.views).toBe(4);
  });

  it('asks for at most fifty titles in one request', async () => {
    const titles = Array.from({ length: 51 }, (_, i) => `T${i}`);
    const { client, requests } = scripted([() => answer([]), () => answer([])]);
    expect((await client.views(titles, TODAY)).size).toBe(51);
    expect(requests.map((r) => r.length)).toEqual([50, 1]);
  });
});
