import { sceneFor, sceneGradient, sceneSvg, type Drawing, type SceneTheme } from '../art/scene.ts';
import type { FilmView } from '../server/films.ts';
import { shownGenre } from './film-label.ts';

/** What a picture needs of a film. A series has no mood tags, so it gets a quiet evening. */
export type ArtFilm = Pick<FilmView, 'id' | 'genres' | 'primaryGenre' | 'look'>;
/** `full`: the open film. `row`: a wide row of a list. `thumb`: a small crop. */
export type ArtSize = 'full' | 'row' | 'thumb';

const KEPT = 200;
/** The pictures used last, the oldest first. */
const pictures = new Map<string, string>();

const scene = (film: ArtFilm, theme: SceneTheme) => sceneFor({ id: film.id, genre: shownGenre(film), look: film.look, theme });

/** The film's picture as an image address. `#` would end the address; the single quotes keep the attribute short. */
export function artAddress(film: ArtFilm, size: ArtSize, theme: SceneTheme): string {
  const drawing: Drawing = size === 'thumb' ? 'thumb' : 'full';
  const { look } = film;
  const key = [film.id, shownGenre(film), look && [look.tone, look.pace, look.intensity, look.complexity], theme, drawing].join('|');
  const address = pictures.get(key) ?? `data:image/svg+xml,${sceneSvg(scene(film, theme), drawing).replaceAll('"', "'").replaceAll('#', '%23')}`;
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
