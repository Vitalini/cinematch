import type { WikipediaClient } from './client.ts';

const HOSTS = new Set(['en.wikipedia.org', 'en.m.wikipedia.org']);
const NON_ARTICLE = /^(special|file|category|talk|user|wikipedia|help|template|portal):/i;

/**
 * The article title of an English Wikipedia URL (desktop or mobile, `/wiki/<title>` or
 * `index.php?title=<title>`), decoded, with underscores as spaces. Null for any other URL,
 * including other languages.
 */
export function articleTitleOf(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !HOSTS.has(url.hostname.toLowerCase())) return null;
  let title: string;
  if (url.pathname === '/w/index.php') title = url.searchParams.get('title') ?? '';
  else if (!url.pathname.startsWith('/wiki/')) return null;
  else {
    try {
      title = decodeURIComponent(url.pathname.slice('/wiki/'.length));
    } catch {
      return null;
    }
  }
  title = title.replace(/_/g, ' ').trim();
  return title === '' || NON_ARTICLE.test(title) ? null : title;
}

/** The Wikidata item of an English Wikipedia URL, following redirects; null when the URL or the page has none. */
export async function qidOfArticleUrl(client: WikipediaClient, url: string): Promise<string | null> {
  const title = articleTitleOf(url);
  return title ? client.wikibaseItem(title) : null;
}
