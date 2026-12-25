import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { artAddress, type ArtFilm } from '../film-art.ts';
import { FilmArt } from '../FilmArt.tsx';

const film: ArtFilm = { id: 'Q1', genres: ['drama'], primaryGenre: 'drama', look: { tone: 2, pace: 2, intensity: 2, complexity: 2 } };

describe('the picture of a film', () => {
  it('is a data address that nothing can end early, and is the same after 200 others', () => {
    const first = artAddress(film, 'full', 'dark');
    expect(first).toMatch(/^data:image\/svg\+xml,<svg [^"#]+<\/svg>$/);
    for (let i = 0; i < 201; i++) artAddress({ ...film, id: `Q${i + 2}` }, 'thumb', 'dark');
    expect(artAddress(film, 'full', 'dark')).toBe(first);
  });

  it('is one drawing for the open film and a row, a smaller one for a thumbnail, and follows the genre, the tags and the theme', () => {
    const full = artAddress(film, 'full', 'dark');
    expect(artAddress(film, 'row', 'dark')).toBe(full);
    expect(artAddress(film, 'thumb', 'dark').length).toBeLessThan(full.length / 2);
    for (const other of [artAddress(film, 'full', 'light'), artAddress({ ...film, look: undefined }, 'full', 'dark'), artAddress({ ...film, primaryGenre: 'war' }, 'full', 'dark')]) expect(other).not.toBe(full);
  });

  it('starts as a box with the colours of both themes and no picture', () => {
    const html = renderToStaticMarkup(createElement(FilmArt, { film, size: 'thumb' }));
    expect(html).toMatch(/class="film-art film-art-thumb" style="background:linear-gradient\(light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\) 0%/);
    expect(html).not.toContain('<img');
  });
});
