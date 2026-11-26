import { describe, expect, it } from 'vitest';
import { createWikipediaClient } from '../client.ts';
import { articleTitleOf, qidOfArticleUrl } from '../qid.ts';

describe('English Wikipedia URLs', () => {
  it('reads the title from desktop, mobile, percent-encoded and index.php URLs', () => {
    expect(articleTitleOf('https://en.wikipedia.org/wiki/Die_Hard')).toBe('Die Hard');
    expect(articleTitleOf('https://en.m.wikipedia.org/wiki/Die_Hard#Plot')).toBe('Die Hard');
    expect(articleTitleOf('https://en.wikipedia.org/wiki/Am%C3%A9lie')).toBe('Amélie');
    expect(articleTitleOf('https://en.wikipedia.org/wiki/100%25_Wolf')).toBe('100% Wolf');
    expect(articleTitleOf('https://en.wikipedia.org/w/index.php?title=Die_Hard&oldid=1')).toBe('Die Hard');
    expect(articleTitleOf('  http://EN.wikipedia.org/wiki/Alien_(film)  ')).toBe('Alien (film)');
  });

  it('refuses other languages, other sites and non-article pages', () => {
    expect(articleTitleOf('https://de.wikipedia.org/wiki/Stirb_langsam')).toBeNull();
    expect(articleTitleOf('https://www.wikidata.org/wiki/Q105598')).toBeNull();
    expect(articleTitleOf('https://en.wikipedia.org/wiki/Special:Random')).toBeNull();
    expect(articleTitleOf('https://en.wikipedia.org/')).toBeNull();
    expect(articleTitleOf('not a url')).toBeNull();
  });

  it('resolves the item through redirects with one pageprops request', async () => {
    const urls: URL[] = [];
    const client = createWikipediaClient({
      cacheDir: null,
      fetch: (async (input: string) => {
        const url = new URL(input);
        urls.push(url);
        return new Response(JSON.stringify({ query: { redirects: [{ from: 'Die hard', to: 'Die Hard' }], pages: [{ title: 'Die Hard', pageprops: { wikibase_item: 'Q105598' } }] } }));
      }) as typeof fetch,
    });
    expect(await qidOfArticleUrl(client, 'https://en.m.wikipedia.org/wiki/Die_hard')).toBe('Q105598');
    expect(urls).toHaveLength(1);
    expect(Object.fromEntries(urls[0]!.searchParams)).toMatchObject({ prop: 'pageprops', ppprop: 'wikibase_item', redirects: '1', titles: 'Die hard' });
    expect(await qidOfArticleUrl(client, 'https://fr.wikipedia.org/wiki/Die_Hard')).toBeNull();
    expect(urls).toHaveLength(1);
  });
});
