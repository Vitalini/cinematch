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

/** The facts of a film in one line: "2021 · 155 min · Science fiction". */
export const filmFacts = (film: FilmView) => {
  const genre = shownGenre(film);
  return [film.year, film.runtimeMin != null ? t.card.minutes(film.runtimeMin) : t.card.unknownRuntime, genre ? genreLabel(genre) : null].filter((x) => x != null).join(' · ');
};
