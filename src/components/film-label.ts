import { genreLabel, t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';

/** A film's title and year, as the pickers show it, so two films of one title tell apart: "Frozen · 2013". */
export const titleAndYear = (f: Pick<FilmView, 'title' | 'year'>) => [f.title, f.year].filter((x) => x != null).join(' · ');

/**
 * The genre a film card names: "animation" for an animated film (the format flag), else the
 * primary genre. Display only: the primary genre stays the film's genre everywhere else.
 */
export const cardGenre = (f: Pick<FilmView, 'genres' | 'primaryGenre'>) => (f.genres.includes('animation') ? 'animation' : f.primaryGenre);

/** The genre a card shows and is coloured by: `cardGenre`, else the first bucket the film has. */
export const shownGenre = (f: Pick<FilmView, 'genres' | 'primaryGenre'>) => cardGenre(f) ?? f.genres[0];

/**
 * The facts of a film in one line, without the ones nobody knows: "2021 · 155 min · Science fiction".
 * A line breaks before a dot, and a fact stays whole.
 */
export const filmFacts = (film: Pick<FilmView, 'year' | 'runtimeMin' | 'genres' | 'primaryGenre'>) => {
  const genre = shownGenre(film);
  return [film.year, film.runtimeMin != null && t.card.minutes(film.runtimeMin), genre && genreLabel(genre)]
    .filter(Boolean)
    .map((fact) => String(fact).replaceAll(' ', '\u00a0'))
    .join(' ·\u00a0');
};
