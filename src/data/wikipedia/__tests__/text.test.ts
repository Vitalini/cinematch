import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { film, filmText, genre, person } from '../../../db/schema.ts';
import { readStep } from '../../setup-state.ts';
import { createWikipediaClient, leadParams, plotParams, plotSection } from '../client.ts';
import { buildText, cleanLead, cutWords, leadExcerpt, modelText, PLOT_WORDS, textReport } from '../text.ts';

/**
 * The shape of a live TextExtracts answer for 20 titles: one title is a redirect, one needs
 * normalisation and one page is missing. Page titles and revision ids are as recorded; the
 * extracts are our own stand-in sentences, not Wikipedia text.
 */
const TITLES = [
  'Monty Python and the Holy Grail',
  'My Neighbor Totoro',
  'When Harry Met Sally...',
  'Amélie',
  'Airplane!',
  'Star Wars (1977 film)',
  'Die Hard',
  'Speed (1994 film)',
  'Groundhog Day (film)',
  "Kiki's Delivery Service",
  'Before Sunrise',
  'School of Rock',
  'Pride & Prejudice (2005 film)',
  'Hot Fuzz',
  'Little Miss Sunshine',
  'The Intouchables',
  'Mad Max: Fury Road',
  'chef (2014 film)',
  'Sing Street',
  'No Such Film Article',
];
const QIDS = TITLES.map((_, i) => `Q${1000 + i}`);
const standIn = (title: string) =>
  `${title} is a film used in this test.[1] It has a plot that we describe in our own words.[citation needed] ` +
  'The second paragraph adds more words so that the lead is long enough to count as full text for the model, ' +
  'with a few more clauses about its making, its release, its reception, its cast, its music and its lasting place in the history of popular film.';

function recordedResponse() {
  const pageTitle = (t: string) => (t === 'Star Wars (1977 film)' ? 'Star Wars (film)' : t === 'chef (2014 film)' ? 'Chef (2014 film)' : t);
  return {
    batchcomplete: true,
    query: {
      normalized: [{ fromencoded: false, from: 'chef (2014 film)', to: 'Chef (2014 film)' }],
      redirects: [{ from: 'Star Wars (1977 film)', to: 'Star Wars (film)' }],
      pages: TITLES.map((t, i) =>
        t === 'No Such Film Article'
          ? { ns: 0, title: t, missing: true }
          : { pageid: 5000 + i, ns: 0, title: pageTitle(t), lastrevid: 1384000000 + i, extract: standIn(pageTitle(t)) },
      ),
    },
  };
}

function fakeFetch(calls: string[]): typeof fetch {
  return (async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify(recordedResponse()), { status: 200 });
  }) as unknown as typeof fetch;
}

let h: DbHandle;
beforeEach(async () => {
  h = await openDb('memory:');
  await h.db.insert(person).values({ id: 'Q1', name: 'A Director' });
  await h.db.insert(genre).values({ id: 'Q157443', label: 'comedy film', bucket: 'comedy' });
  await h.db.insert(film).values(
    TITLES.map((t, i) => ({
      id: QIDS[i]!,
      title: t.replace(/ \(.*\)$/, ''),
      enwikiTitle: t,
      year: 1990 + i,
      description: i === 19 ? null : `${1990 + i} film`,
      genreQids: i === 19 ? [] : ['Q157443'],
      directorQids: ['Q1'],
    })),
  );
});
afterEach(async () => {
  await h.close();
});

describe('Wikipedia lead client', () => {
  it('sends the TextExtracts parameters with maxlag', () => {
    const p = leadParams(['A', 'B']);
    expect(p).toMatchObject({ prop: 'extracts|info', exintro: '1', explaintext: '1', exlimit: '20', redirects: '1', maxlag: '5', formatversion: '2', titles: 'A|B' });
  });

  it('maps redirected, normalised and missing titles back to the requested titles', async () => {
    const client = createWikipediaClient({ fetch: fakeFetch([]), cacheDir: null, userAgent: 'test' });
    const leads = await client.leads(TITLES);
    expect(leads.map((l) => l.title)).toEqual(TITLES);
    const byTitle = new Map(leads.map((l) => [l.title, l]));
    expect(byTitle.get('Star Wars (1977 film)')!.extract).toContain('Star Wars (film) is a film');
    expect(byTitle.get('chef (2014 film)')!.extract).toContain('Chef (2014 film) is a film');
    expect(byTitle.get('No Such Film Article')).toEqual({ title: 'No Such Film Article', extract: null, revid: null });
    expect(byTitle.get('Die Hard')!.revid).toBe(1384000006);
  });

  it('waits and retries on a maxlag error', async () => {
    const waits: number[] = [];
    let n = 0;
    const doFetch = (async () =>
      ++n === 1
        ? new Response(JSON.stringify({ error: { code: 'maxlag' } }), { status: 200, headers: { 'retry-after': '2' } })
        : new Response(JSON.stringify(recordedResponse()), { status: 200 })) as unknown as typeof fetch;
    const client = createWikipediaClient({ fetch: doFetch, cacheDir: null, userAgent: 'test', sleep: async (ms) => void waits.push(ms) });
    await client.leads(TITLES);
    expect(waits).toEqual([2000]);
  });
});

describe('lead text', () => {
  it('removes citation markers and doubled spaces', () => {
    expect(cleanLead('A film  ( ; born 1950) by X.[1][a] It won.[citation needed]\n\nMore text .')).toBe('A film (born 1950) by X. It won. More text.');
  });

  it('cuts the excerpt after two sentences and skips initials', () => {
    expect(leadExcerpt('Directed by J. R. Smith, it is a film. It was a hit. It won prizes.')).toBe('Directed by J. R. Smith, it is a film. It was a hit.');
  });

  it('cuts a plot to a word budget at the last full sentence past half of it', () => {
    expect(cutWords('One two three.  Four five', 10)).toBe('One two three. Four five');
    expect(cutWords('One two three. Four five six seven', 5)).toBe('One two three.');
    expect(cutWords('One. Two three four five six', 5)).toBe('One. Two three four five');
  });

  it('uses the plot section instead of the lead when there is one', () => {
    const facts = { title: 'X', year: 2001, description: '2001 film by Y', genres: ['drama film'], directors: ['Y'] };
    expect(modelText(facts, 'X is a film that won awards.', 'A woman  finds a map.[2] She follows it.')).toBe(
      'X (2001). 2001 film by Y. Genres: drama film. Directed by Y. A woman finds a map. She follows it.',
    );
    const long = Array.from({ length: 400 }, (_, i) => `w${i}`).join(' ');
    expect(modelText(facts, null, long).split(' ').length).toBe(12 + PLOT_WORDS);
  });

  it('fills the document template', () => {
    expect(modelText({ title: 'X', year: 2001, description: '2001 film by Y', genres: ['drama film'], directors: ['Y'] }, 'X is a film.')).toBe(
      'X (2001). 2001 film by Y. Genres: drama film. Directed by Y. X is a film.',
    );
  });
});

describe('text step', () => {
  it('stores full text for leads and thin text from Wikidata when the lead is missing', async () => {
    const calls: string[] = [];
    const client = createWikipediaClient({ fetch: fakeFetch(calls), cacheDir: null, userAgent: 'test' });
    const r = await buildText(h.db, client);
    expect(calls).toHaveLength(1);
    expect(r).toMatchObject({ films: 20, full: 19, thin: 1, none: 0 });

    const rows = await h.db.select().from(filmText).orderBy(asc(filmText.filmId));
    const starWars = rows.find((t) => t.filmId === QIDS[5])!;
    expect(starWars.textEn).toMatch(/^Star Wars \(1995\)\. 1995 film\. Genres: comedy film\. Directed by A Director\. Star Wars \(film\) is a film/);
    expect(starWars.textEn).not.toMatch(/\[1\]|\[citation needed\]/);
    expect(starWars.leadExcerpt).toBe('Star Wars (film) is a film used in this test. It has a plot that we describe in our own words.');
    expect(starWars.wpRevid).toBe(1384000005);
    const missing = rows.find((t) => t.filmId === QIDS[19])!;
    expect(missing).toMatchObject({ textQuality: 'thin', textEn: 'No Such Film Article (2009). Directed by A Director.', leadExcerpt: null });

    expect((await readStep(h.db, 'text'))?.status).toBe('done');
    expect((await textReport(h.db)).lines.at(-1)).toBe('full >= 85%: OK (95.0%)');
  });

  it('keeps the text hash when the lead is unchanged', async () => {
    const client = () => createWikipediaClient({ fetch: fakeFetch([]), cacheDir: null, userAgent: 'test' });
    await buildText(h.db, client());
    const before = await h.db.select({ id: filmText.filmId, hash: filmText.textHash }).from(filmText).orderBy(asc(filmText.filmId));
    await buildText(h.db, client());
    const after = await h.db.select({ id: filmText.filmId, hash: filmText.textHash }).from(filmText).orderBy(asc(filmText.filmId));
    expect(after).toEqual(before);
  });
});

describe('plot sections', () => {
  const article = ['Lead paragraph.', '', '== Plot ==', 'A linguist meets visitors.', '=== Part two ===', 'She learns their language.', '', '== Cast ==', 'Someone.'].join('\n');

  it('takes the first plot-like section without its sub-headings, else null', () => {
    expect(plotSection(article)).toBe('A linguist meets visitors.\nShe learns their language.');
    expect(plotSection(article.replace('== Plot ==', '== Synopsis =='))).toBe('A linguist meets visitors.\nShe learns their language.');
    expect(plotSection('Lead.\n\n== Production ==\nFilming.')).toBeNull();
    expect(plotSection('Lead.\n\n== Plot ==\n\n== Cast ==\nX.')).toBeNull();
  });

  it('fetches one page per request, caches only the section and answers cache-only lookups', async () => {
    const calls: string[] = [];
    const fetch = (async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ query: { pages: [{ title: 'Arrival (film)', lastrevid: 7, extract: article }] } }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const dir = mkdtempSync(join(tmpdir(), 'plot-'));
    const client = createWikipediaClient({ fetch, plotCacheDir: dir, sleep: async () => {} });
    expect(await client.plot('Arrival (film)', { cacheOnly: true })).toBeUndefined();
    const plot = await client.plot('Arrival (film)');
    expect(plot).toEqual({ title: 'Arrival (film)', plot: 'A linguist meets visitors.\nShe learns their language.', revid: 7 });
    expect(await client.plot('Arrival (film)', { cacheOnly: true })).toEqual(plot);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!).searchParams.get('titles')).toBe(plotParams('Arrival (film)').titles);
    expect(new URL(calls[0]!).searchParams.get('maxlag')).toBe('5');
  });
});
