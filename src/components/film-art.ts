import { sceneFor, sceneGradient, sceneSvg, type Drawing, type SceneTheme, type Shot } from '../art/scene.ts';
import type { FilmView } from '../server/films.ts';
import { shownGenre } from './film-label.ts';

/** What a picture needs of a film. A series has no mood tags, so it gets a quiet evening, and no images. */
export type ArtFilm = Pick<FilmView, 'id' | 'genres' | 'primaryGenre' | 'look' | 'images'>;
/** `full`: the open film. `row`: a wide row of a list. `thumb`: a small crop. */
export type ArtSize = 'full' | 'row' | 'thumb';

const KEPT = 200;
/** The pictures used last, the oldest first. */
const pictures = new Map<string, string>();

const scene = (film: ArtFilm, theme: SceneTheme, shot?: Shot) => sceneFor({ id: film.id, genre: shownGenre(film), look: film.look, theme, shot });

/** The film's picture as an image address. `#` would end the address; the single quotes keep the attribute short. */
export function artAddress(film: ArtFilm, size: ArtSize, theme: SceneTheme, shot?: Shot): string {
  const drawing: Drawing = size === 'thumb' ? 'thumb' : 'full';
  const { look } = film;
  const key = [film.id, shownGenre(film), look && [look.tone, look.pace, look.intensity, look.complexity], theme, drawing, shot].join('|');
  const address = pictures.get(key) ?? `data:image/svg+xml,${sceneSvg(scene(film, theme, shot), drawing).replaceAll('"', "'").replaceAll('#', '%23')}`;
  pictures.delete(key);
  pictures.set(key, address);
  if (pictures.size > KEPT) pictures.delete(pictures.keys().next().value!);
  return address;
}

/** The scene's colours for both themes: the first paint has them, before the theme is known to the script. */
export function artGround(film: ArtFilm): string {
  const light = sceneGradient(scene(film, 'light'));
  const dark = sceneGradient(scene(film, 'dark'));
  return `linear-gradient(${light.map(([colour, at], i) => `light-dark(${colour}, ${dark[i]![0]}) ${at}%`).join(', ')})`;
}

/**
 * The composition of each film of one list. A film keeps its own, unless a film above it shows the
 * same scene family in the same composition: then it takes the next free one of that family. A fifth
 * film of one family finds none free and keeps its own.
 */
export function listShots(films: readonly ArtFilm[]): Shot[] {
  const taken = new Set<string>();
  return films.map((film) => {
    const { family, shot: own } = scene(film, 'dark');
    const next = [0, 1, 2, 3].map((n) => ((own + n) % 4) as Shot);
    const shot = next.find((s) => !taken.has(`${family} ${s}`)) ?? own;
    taken.add(`${family} ${shot}`);
    return shot;
  });
}
