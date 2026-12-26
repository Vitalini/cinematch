import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { isMain } from '../src/cli.ts';
import { fromRoot } from '../src/paths.ts';

/** Pictures that the pages name before `npm run shots -- readme` has drawn them. */
const PENDING = ['limits-dark', 'limits-light', 'taste-dark', 'taste-light'].map((name) => `.github/assets/${name}.webp`);

const withoutFences = (text: string) => text.replace(/^( *)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ *\2 *$/gm, '');
const withoutCode = (text: string) => withoutFences(text).replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, '');

/** The anchors GitHub gives a page: one for each heading, with a count behind a repeated one, and the ids in its HTML. */
export function anchors(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const found = new Set<string>();
  for (const [, heading] of withoutFences(markdown).matchAll(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const text = heading!.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '');
    const slug = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replaceAll(' ', '-');
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    found.add(n ? `${slug}-${n}` : slug);
  }
  for (const [, id] of withoutCode(markdown).matchAll(/<[^>]*\s(?:id|name)="([^"]+)"/g)) found.add(id!);
  return found;
}

/** The targets of the links and pictures of a page, without those of other hosts. */
export function targets(markdown: string): string[] {
  const text = withoutCode(markdown);
  const inline = text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^)]*)?\)/g);
  const named = text.matchAll(/^ {0,3}\[[^\]]+\]:\s+<?([^\s>]+)/gm);
  const html = text.matchAll(/\s(?:href|src|srcset)="([^"\s]+)/g);
  return [...inline, ...named, ...html].map(([, target]) => target!).filter((target) => !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(target));
}

/** The links of `file` that lead nowhere. `read` gives the text of a page, `exists` tells whether a path is there. */
export function brokenLinks(file: string, read: (path: string) => string, exists: (path: string) => boolean): string[] {
  return targets(read(file)).filter((target) => {
    const [path = '', anchor] = target.split('#');
    const to = path ? normalize(join(path.startsWith('/') ? '.' : dirname(file), decodeURI(path.split('?')[0]!))) : file;
    if (to.startsWith('..') || !exists(to)) return true;
    return !!anchor && to.endsWith('.md') && !anchors(read(to)).has(decodeURIComponent(anchor));
  });
}

if (isMain(import.meta.url)) {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: fromRoot(), encoding: 'utf8' }).split('\0').filter(Boolean);
  const paths = new Set(tracked.flatMap((path) => path.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'))));
  const pages = tracked.filter((path) => path.endsWith('.md') && existsSync(fromRoot(path)) && statSync(fromRoot(path)).isFile());
  const read = (path: string) => readFileSync(fromRoot(path), 'utf8');
  const exists = (path: string) => paths.has(path.replace(/\/$/, '')) || path === '.' || PENDING.includes(path);
  const broken = pages.flatMap((page) => brokenLinks(page, read, exists).map((target) => `${page}: ${target}`));
  for (const line of broken) console.log(line);
  const waiting = PENDING.filter((path) => !paths.has(path)).length;
  console.log(`${broken.length} broken links in ${pages.length} Markdown files${waiting ? `, ${waiting} pictures not drawn yet` : ''}`);
  if (broken.length) process.exitCode = 1;
}
