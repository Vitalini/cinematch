import type { FilmView } from '../server/films.ts';

/** A film's title and year, as the pickers show it, so two films of one title tell apart: "Frozen · 2013". */
export const titleAndYear = (f: Pick<FilmView, 'title' | 'year'>) => [f.title, f.year].filter((x) => x != null).join(' · ');
