import { describe, expect, it } from 'vitest';
import { anchors, brokenLinks, targets } from '../check-links.ts';

describe('anchors', () => {
  it('follow the rules of GitHub', () => {
    const page = '# API & MCP\n## Requests again with `drop`\n## Save, revisit and count\n## Same\n## Same\n### Über_uns\n## [A link](x.md)\n<a id="own"></a>\n```sh\n# a comment\n```\n';
    expect([...anchors(page)]).toEqual(['api--mcp', 'requests-again-with-drop', 'save-revisit-and-count', 'same', 'same-1', 'über_uns', 'a-link', 'own']);
  });
});

describe('targets', () => {
  it('are the local links and pictures, not code and not other hosts', () => {
    const page = '[a](a.md#x) ![b](b.webp "title") [web](https://example.org) `[code](no.md)`\n```\n[fence](no.md)\n```\n<a href="c.md"><img src="d.webp"></a>\n[ref]: e.md\n';
    expect(targets(page)).toEqual(['a.md#x', 'b.webp', 'e.md', 'c.md', 'd.webp']);
  });
});

describe('brokenLinks', () => {
  const files: Record<string, string> = {
    'README.md': '# Top\n[ok](docs/a.md#part) [here](#top) [gone](docs/b.md) [no anchor](docs/a.md#other) [here not](#bottom)',
    'docs/a.md': '## Part\n[up](../README.md#top) [out](../../x.md) [root](/README.md)',
  };
  const check = (file: string) => brokenLinks(file, (path) => files[path]!, (path) => path in files);

  it('names a missing file, a missing anchor and a path outside the repository', () => {
    expect(check('README.md')).toEqual(['docs/b.md', 'docs/a.md#other', '#bottom']);
    expect(check('docs/a.md')).toEqual(['../../x.md']);
  });
});
