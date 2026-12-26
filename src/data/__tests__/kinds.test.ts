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

describe('the kinds that the definition of the film names', () => {
  it.each([
    ['The Gay Divorcee', 'The Gay Divorcee is a 1934 American musical romantic comedy film directed by Mark Sandrich.', ['comedy', 'music', 'romance']],
    ['Gotham', 'Gotham is a 2008 American anime-influenced adult animated superhero anthology film based on comics.', ['animation']],
    ['Shaun', 'Shaun (known as Dead) is a 2004 zombie comedy horror film directed by Edgar Wright.', ['comedy', 'horror']],
    ['Home', 'Home is a 2005 American family comedy film.', ['comedy', 'family']],
    ['Home', 'Home is a 2005 family drama film.', ['drama']],
    ['Childhood', 'Childhood is a 2022 animated coming of age drama film.', ['animation', 'drama']],
    // A mark in the title or in brackets ends no sentence.
    ['Boo! The Start', 'Boo! The Start is a 2009 comedy horror film.', ['comedy', 'horror']],
    ['Moon', "Moon (French: Lune, lit. 'Full'; transl. The Moon, which is a horror film) is a 1984 French romantic film.", ['romance']],
    // Not what the film is.
    ['Bride', 'Bride is a 1935 play, filmed as a comedy film.', []],
    ['Remake', 'Remake is a 2019 American film based on the animated series of the same name.', []],
    ['Remake', 'Remake is a 2019 American live-action animated fantasy film.', ['fantasy']],
    ['Remake', 'Remake is a 2019 live-action adaptation of the romantic comedy film.', []],
    ['Spy', 'Spy is a 1965 Cold War film.', []],
    ['Front', 'Front is a 1965 war film.', ['war']],
    ['Hero', 'Hero is a 2005 American comic book film.', []],
    ['War Bride', 'War Bride is a 1949 comedy film.', ['comedy']],
    // What the article says the film is not.
    ['Quiet', 'Quiet is a 2020 American non-musical drama film.', ['drama']],
    ['Quiet', 'Quiet is a 2020 non-animated family film.', ['family']],
    ['Quiet', 'Quiet is a 2020 no-romance comedy film.', ['comedy']],
    ['Quiet', 'Quiet is a not very romantic but comedic film.', ['comedy']],
    // Another subject.
    ['Set', 'Set follows two inept actors. Their next project is a horror film.', []],
    ['Set', 'Set is a 2020 comedy film. It is a horror film within a film.', ['comedy']],
    ['Set', 'Set, whose hero is a horror film director, is a 2020 comedy film.', ['comedy']],
    ['Set', '', []],
  ])('%s: %s', (title, lead, kinds) => {
    expect(leadKinds(title, lead)).toEqual(kinds);
  });

  it('gives none without an article', () => {
    expect(leadKinds('Home', null)).toEqual([]);
  });
});
