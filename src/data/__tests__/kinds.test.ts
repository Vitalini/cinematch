import { describe, expect, it } from 'vitest';
import { genreKinds, leadKinds } from '../kinds.ts';

describe('the kinds of the stored genre items', () => {
  it('reads the parts of a compound genre, and an animated class', () => {
    expect(genreKinds(['Q860626'], false)).toEqual(['comedy', 'romance']);
    expect(genreKinds(['Q224700', 'Q3038946'], false)).toEqual(['comedy', 'drama', 'horror', 'romance']);
    expect(genreKinds([], true)).toEqual(['animation']);
    // Live action mixed with animation, and an unknown genre.
    expect(genreKinds(['Q25110269', 'Q1'], false)).toEqual([]);
  });
});

describe('the kinds that the first sentence names', () => {
  it.each([
    ['The Gay Divorcee is a 1934 American musical romantic comedy film directed by Mark Sandrich.', ['comedy', 'music', 'romance']],
    ['Gotham is a 2008 American anime-influenced adult animated superhero anthology film based on comics.', ['animation']],
    ['Shaun (known as Dead) is a 2004 zombie comedy horror film directed by Edgar Wright.', ['comedy', 'horror']],
    ['Bride is a 1935 comedy thriller, written by A. B.', ['comedy', 'thriller']],
    ['Home is a 2005 American family comedy film.', ['comedy', 'family']],
    ['Home is a 2005 family drama film.', ['drama']],
    // Not what the film is.
    ['Remake is a 2019 American film based on the animated series of the same name.', []],
    ['Remake is a 2019 American live-action animated fantasy film.', ['fantasy']],
    ['Remake is a 2019 live-action adaptation of the romantic comedy.', []],
    ['Spy is a 1965 Cold War film.', []],
    ['Front is a 1965 war film.', ['war']],
    ['Hero is a 2005 American comic book film.', []],
    ['', []],
  ])('%s', (lead, kinds) => {
    expect(leadKinds(lead)).toEqual(kinds);
  });

  it('gives none without an article', () => {
    expect(leadKinds(null)).toEqual([]);
  });
});
