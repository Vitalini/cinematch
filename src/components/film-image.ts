import { createContext, useContext } from 'react';
import { IMAGE_SIZES, type ImageKind, type ImageSize } from '../data/tmdb/image-address.ts';

const PageShowsImages = createContext(false);
/** Set by `FilmImages`, together with the credit: no image shows on a page without it. */
export const FilmImagesProvider = PageShowsImages.Provider;
export const useFilmImages = () => useContext(PageShowsImages);

const LogoInPlace = createContext(false);
/** Whether the server has the file of the TMDB logo. Without it the credit of a rating is words alone. */
export const TmdbLogoProvider = LogoInPlace.Provider;
export const useTmdbLogo = () => useContext(LogoInPlace);

const RATIO: Record<ImageKind, number> = { poster: 2 / 3, backdrop: 16 / 9 };
/** A file this much narrower than the place still looks sharp in it. */
const CLOSE = 0.94;

/** The smallest file that fills a place of this many CSS pixels, or the largest there is. A screen of 3x counts as 2x. */
export function imageSize(kind: ImageKind, width: number, height: number, density: number): ImageSize {
  const target = Math.max(width, height * RATIO[kind]) * Math.min(density, 2);
  const sizes: readonly ImageSize[] = IMAGE_SIZES[kind];
  return sizes.find((size) => Number(size.slice(1)) >= target * CLOSE) ?? sizes.at(-1)!;
}

/** The images a phone starts on a page before the person does anything. */
export const FIRST_STARTS = 6;

/** The images that load at one time. A browser opens six connections to one server: the scenes and the taps need the others. */
export const LOADS_AT_ONCE = 4;

/** An image that takes longer than this gets the scene in its place until it comes. */
export const LATE_MS = 400;

/**
 * Which images of the page may start. On a phone the first six do, and the others wait for a scroll,
 * a key or a tap. Then each waits for a free load. An image that failed is not asked for again on the same page.
 */
export function createImageStarts() {
  let left = FIRST_STARTS;
  let acted = false;
  let loading = 0;
  const waiting = new Set<() => void>();
  const inLine = new Set<() => void>();
  const failed = new Set<string>();
  const fill = () => {
    for (const load of inLine) {
      if (loading >= LOADS_AT_ONCE) return;
      inLine.delete(load);
      loading++;
      load();
    }
  };
  return {
    /**
     * Runs `start` now, or when its turn comes; `standIn` says that the scene stands in until then. The box
     * calls the `done` it gets once the image is there or has failed. Returns the way out, for a box that leaves.
     */
    ask(address: string, phone: boolean, start: (done: () => void) => void, standIn: () => void): () => void {
      if (failed.has(address)) {
        standIn();
        return () => {};
      }
      let late: ReturnType<typeof setTimeout> | undefined;
      let holds = false;
      const done = () => {
        if (!holds) return;
        holds = false;
        loading--;
        fill();
      };
      const load = () => {
        clearTimeout(late);
        holds = true;
        start(done);
      };
      const line = () => {
        late = setTimeout(standIn, LATE_MS);
        inLine.add(load);
        fill();
      };
      if (acted || !phone || left > 0) {
        left--;
        line();
      } else {
        standIn();
        waiting.add(line);
      }
      return () => {
        clearTimeout(late);
        waiting.delete(line);
        inLine.delete(load);
        done();
      };
    },
    fail: (address: string) => void failed.add(address),
    act() {
      acted = true;
      const lines = [...waiting];
      waiting.clear();
      for (const line of lines) line();
    },
    newPage() {
      left = FIRST_STARTS;
      acted = false;
      failed.clear();
    },
  };
}

export const imageStarts = createImageStarts();

/**
 * Follows one image until it is decoded. `on` hears `late` at most once, then `shown` or `failed`. After the
 * returned function has run it hears nothing, so an image never shows in a box that has moved on to another film.
 * `waited` is the time the image already stood in line.
 */
export function followImage(decode: () => Promise<void>, on: (now: 'late' | 'shown' | 'failed') => void, waited = 0): () => void {
  let over = false;
  const late = setTimeout(() => on('late'), Math.max(0, LATE_MS - waited));
  const stop = () => {
    over = true;
    clearTimeout(late);
  };
  const end = (now: 'shown' | 'failed') => () => {
    if (over) return;
    stop();
    on(now);
  };
  decode().then(end('shown'), end('failed'));
  return stop;
}
