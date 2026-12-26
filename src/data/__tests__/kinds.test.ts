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
    ['Remake', 'Remake is a 1965 sequel to the French comedy film The Troops.', []],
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
    // The first "is a" belongs to another subject, and no later one is read in its place.
    ['Set', 'Set, whose hero is a horror film director, is a 2020 comedy film.', []],
    ['Set', 'Set is a 2018 American comedy about two filmmakers whose first project is a horror film.', []],
    ['Set', 'Set follows two filmmakers whose first project is a horror film.', []],
    ['Set', 'In Set, the first project of two filmmakers is a horror film.', []],
    ['Set', 'Set is a 1935 play and a horror film.', []],
    ['Set', 'Set is a 2020 comedy \u2014 a horror film it is not.', []],
    ['Set', 'Set is a 2020 comedy film about a horror film.', ['comedy']],
    ['Set', 'Set is a 2019 comedy directed by a horror film maker.', []],
    ['Set', 'Set is a 2000 slasher film parody.', []],
    ['Set', 'Set tells of two actors.', []],
    // Every hyphen and every space.
    ['Quiet', 'Quiet is a 2020 American non\u2011musical drama film.', ['drama']],
    ['Quiet', 'Quiet is a 2020 American non\u2013musical drama film.', ['drama']],
    ['Quiet', 'Quiet is a 2020\u00A0science\u2011fiction\u202Fcomedy\u00A0film.', ['comedy', 'science_fiction']],
    ['Spider\u2011Man', 'Spider-Man is a 2002 action film.', ['action']],
    ['Quiet', 'Quiet is a 2020 horror-inspired comedy film.', ['comedy']],
    // Modifiers with a hyphen.
    ['Childhood', 'Childhood is a 2026 American animated coming-of-age comedy film.', ['animation', 'comedy']],
    ['Childhood', 'Childhood is a 2019 internationally co-produced made-for-television war drama film.', ['drama', 'war']],
    ['Childhood', 'Childhood is a 2019 American animated musical fantasy film.', ['animation', 'fantasy', 'music']],
    // The other names of the film, and the other nouns for one.
    ['Night', 'Night (Italian: Notte (originale)), also known as The Long Night in the United States, is a 1961 drama film.', ['drama']],
    ['The Wild Cat', 'The Wildcat is a 1921 German comedy film.', ['comedy']],
    ['Lamp', 'Lamp is a 1986 American animated short directed by a sculptor.', ['animation']],
    ['Lamp', 'Lamp is an animated feature.', ['animation']],
    ['Lamp', 'Lamp is a short horror movie.', ['horror']],
    ['Lamp', 'Lamp is a 1986 horror short story.', []],
    ['Set', '', []],
  ])('%s: %s', (title, lead, kinds) => {
    expect(leadKinds(title, lead)).toEqual(kinds);
  });

  it('gives none without an article', () => {
    expect(leadKinds('Home', null)).toEqual([]);
  });
});
