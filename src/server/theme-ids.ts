/** Theme ids, apart from the theme queries so that client code can import them without server code. */

/** Genre themes: each id is also the film's genre bucket. */
export const GENRE_THEME_IDS = ['action', 'comedy', 'drama', 'science_fiction', 'horror', 'thriller', 'romance', 'animation', 'documentary', 'crime', 'fantasy'] as const;
export type GenreTheme = (typeof GENRE_THEME_IDS)[number];

export const DECADES = [1970, 1980, 1990, 2000, 2010, 2020] as const;
export type DecadeId = `${(typeof DECADES)[number]}s`;

export type ThemeId = GenreTheme | 'classics' | DecadeId | 'franchise' | 'series';
