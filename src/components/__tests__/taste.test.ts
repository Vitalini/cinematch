import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FilmView } from '../../server/films.ts';
import type { ThemeId } from '../../server/themes.ts';
import { PackChips, PackProgressLine, shownPacks } from '../PackChips.tsx';
import { TasteRow } from '../TasteRow.tsx';

const film = { id: 'Q1', title: 'Groundhog Day', year: 1993, genres: ['comedy'], primaryGenre: 'comedy' } as unknown as FilmView;
const text = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

describe('a Taste row', () => {
  it('names the film, its year and genre, and has one group with the three words', () => {
    const html = renderToStaticMarkup(createElement(TasteRow, { film, level: 'loved', onRate: () => {} }));
    expect(html.match(/role="radiogroup"/g)).toHaveLength(1);
    expect(text(html)).toBe('|Groundhog Day|1993 · Comedy|Loved it|It was OK|Not for me|');
    expect(html).toContain('data-level="loved"');
  });

  it('shows the message of its last save', () => {
    const html = renderToStaticMarkup(createElement(TasteRow, { film, level: null, onRate: () => {}, message: { id: 1, text: 'Not saved.', tone: 'error' as const, onRetry: () => {} } }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-action="retry"');
  });
});

describe('the packs', () => {
  const packs: ThemeId[] = ['comedy', 'drama', 'thriller', 'crime', '2000s'];

  it('shows three in the order given, the chosen one too, and all when asked', () => {
    expect(shownPacks(packs, null, false)).toEqual(['comedy', 'drama', 'thriller']);
    expect(shownPacks(packs, '2000s', false)).toEqual(['comedy', 'drama', 'thriller', '2000s']);
    expect(shownPacks(packs, 'drama', false)).toEqual(['comedy', 'drama', 'thriller']);
    expect(shownPacks(packs, null, true)).toEqual(packs);
  });

  it('starts with the starting pack, leaves out a theme with no pack, and ends with All packs only when more are hidden', () => {
    const render = (ids: readonly ThemeId[]) =>
      renderToStaticMarkup(createElement(PackChips, { themes: [...ids.map((id) => ({ id, pack: true })), { id: 'series' as const, pack: false }], progressOf: (id) => (id === 'drama' ? { rated: 9, loved: 0, goal: 10 } : null), active: 'drama', onChoose: () => {} }));
    expect(text(render(packs))).toBe('|Packs|Well-known|Comedy|Drama|9 of 10 rated|Thriller|All packs|');
    expect(render(packs).match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(text(render(packs.slice(0, 3)))).not.toContain('All packs');
    expect(render([])).toBe('');
  });

  it('writes both badge counts in numbers, capped at the goal', () => {
    const line = (rated: number, loved: number) => text(renderToStaticMarkup(createElement(PackProgressLine, { progress: { rated, loved, goal: 10 } })));
    expect(line(6, 3)).toBe('|Rated 6 of 10|, |Loved 3 of 10|');
    expect(line(12, 0)).toBe('|Rated 10 of 10|, |Loved 0 of 10|');
  });
});
