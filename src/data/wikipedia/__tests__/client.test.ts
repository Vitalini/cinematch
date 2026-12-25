import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createWikipediaClient } from '../client.ts';

const DAY = '2026-12-24';
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A client that gets the given answers in turn. */
function client(...answers: object[]) {
  const urls: URL[] = [];
  const cacheDir = mkdtempSync(join(tmpdir(), 'wp-client-'));
  dirs.push(cacheDir);
  const fetchStub = (async (input: string) => {
    urls.push(new URL(input));
    return new Response(JSON.stringify(answers[urls.length - 1]));
  }) as typeof fetch;
  return { urls, wikipedia: createWikipediaClient({ cacheDir, fetch: fetchStub }) };
}

describe('daily lists of the English Wikipedia', () => {
  it('follows a category to its end, once per day', async () => {
    const { urls, wikipedia } = client(
      { continue: { cmcontinue: 'next', continue: '-||' }, query: { categorymembers: [{ title: 'Made A' }] } },
      { query: { categorymembers: [{ title: 'Made B' }] } },
      { query: { categorymembers: [] } },
    );
    expect(await wikipedia.categoryMembers('2026 films', DAY)).toEqual(['Made A', 'Made B']);
    expect(await wikipedia.categoryMembers('2026 films', DAY)).toEqual(['Made A', 'Made B']);
    expect(urls).toHaveLength(2);
    expect(urls[1]!.searchParams.get('cmcontinue')).toBe('next');
    expect(await wikipedia.categoryMembers('2026 films', '2026-12-25')).toEqual([]);
  });

  it('gives an article that two titles lead to once, and leaves out a missing page', async () => {
    const { wikipedia } = client({
      query: {
        redirects: [{ from: 'Made Old Name', to: 'Made A' }],
        pages: [
          { title: 'Made A', pageprops: { wikibase_item: 'Q1' }, revisions: [{ revid: 5, slots: { main: { content: 'text' } } }] },
          { title: 'Made Gone', missing: true },
        ],
      },
    });
    expect(await wikipedia.firstSections(['Made Old Name', 'Made A', 'Made Gone'], DAY)).toEqual([{ title: 'Made A', qid: 'Q1', revid: 5, wikitext: 'text' }]);
  });

  it('puts the categories of a continued answer together', async () => {
    const { urls, wikipedia } = client(
      { continue: { clcontinue: 'x', continue: '||' }, query: { pages: [{ title: 'Made A', categories: [{ title: 'Category:One' }] }, { title: 'Made B' }] } },
      { query: { pages: [{ title: 'Made A', categories: [{ title: 'Category:Two' }] }, { title: 'Made B', categories: [{ title: 'Category:Three' }] }] } },
    );
    expect(await wikipedia.categoriesOf(['Made A', 'Made B'], DAY)).toEqual(new Map([['Made A', ['One', 'Two']], ['Made B', ['Three']]]));
    expect(urls).toHaveLength(2);
  });
});
