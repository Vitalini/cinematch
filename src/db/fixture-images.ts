/** The images a film of the browser tests has: a fixed rule on its id, so each kind of film is there. */
export function fixtureImages(filmId: string): { poster: boolean; backdrop: boolean } {
  const n = Number(filmId.slice(1)) % 4;
  return { poster: n === 0 || n === 2, backdrop: n === 0 || n === 1 };
}
