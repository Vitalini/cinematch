import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { sceneFor } from '../../art/scene.ts';
import { artAddress, listShots, type ArtFilm } from '../film-art.ts';
import { shownGenre } from '../film-label.ts';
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

describe('the compositions of one list', () => {
  const films = (n: number, from = 0) => Array.from({ length: n }, (_, i): ArtFilm => ({ ...film, id: `Q${from + i}` }));
  const familyOf = (f: ArtFilm) => sceneFor({ id: f.id, genre: shownGenre(f), look: f.look }).family;
  /** Films of one genre and one scene family. */
  const alike = films(60).filter((f, _, all) => familyOf(f) === familyOf(all[0]!));

  it('never repeat a scene family in one composition, over the films of the catalog five at a time', () => {
    const lines = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const looks = new Map(lines('catalog/film-tags.jsonl').map(({ id, t: tone, p: pace, i: intensity, c: complexity }) => [id, { tone, pace, intensity, complexity }]));
    const all = lines('fixtures/catalog/films.jsonl').map((f): ArtFilm => ({ id: f.id, genres: f.genre_buckets, primaryGenre: f.primary_genre, look: looks.get(f.id) }));
    let changed = 0;
    for (let at = 0; at + 5 <= all.length; at++) {
      const list = all.slice(at, at + 5);
      const shots = listShots(list);
      const families = list.map(familyOf);
      const most = Math.max(...families.map((f) => families.filter((g) => g === f).length));
      if (most < 5) expect(new Set(shots.map((s, i) => `${families[i]} ${s}`)).size).toBe(5);
      if (shots.some((s, i) => s !== listShots([list[i]!])[0])) changed++;
    }
    expect(changed).toBeGreaterThan(0);
  });

  it('use all four of one family before one repeats, and the first film keeps its own', () => {
    const shots = listShots(alike.slice(0, 4));
    expect(new Set(shots).size).toBe(4);
    expect(artAddress(alike[0]!, 'full', 'dark', shots[0])).toBe(artAddress(alike[0]!, 'full', 'dark'));
  });

  it('are the same for the same list, and a fifth film of one family keeps its own', () => {
    const list = alike.slice(0, 5);
    expect(listShots(list)).toEqual(listShots(list));
    expect(listShots(list)[4]).toBe(listShots([list[4]!])[0]);
  });

  it('change the picture only where a card above shows the same family in the same composition', () => {
    const list: ArtFilm[] = [film, { ...film, primaryGenre: 'war' }, film];
    const own = listShots([film])[0]!;
    expect(listShots(list)).toEqual([own, listShots([list[1]!])[0], (own + 1) % 4]);
    expect(artAddress(film, 'thumb', 'dark', ((own + 1) % 4) as 0)).not.toBe(artAddress(film, 'thumb', 'dark'));
  });
});
