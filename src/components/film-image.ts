import { createContext, useContext } from 'react';
import { IMAGE_SIZES, type ImageKind, type ImageSize } from '../data/tmdb/image-address.ts';

const PageShowsImages = createContext(false);
/** Set by `FilmImages`, together with the credit: no image shows on a page without it. */
export const FilmImagesProvider = PageShowsImages.Provider;
export const useFilmImages = () => useContext(PageShowsImages);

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

/**
 * Which images of the page may start. On a phone the first six do, and the others wait for a scroll,
 * a key or a tap. An image that failed is not asked for again on the same page.
 */
export function createImageStarts() {
  let left = FIRST_STARTS;
  let acted = false;
  const waiting = new Set<() => void>();
  const failed = new Set<string>();
  return {
    /** Runs `start` now, or after the first act; `drawn` says that the scene stands in until then. Returns the way out of the queue. */
    ask(address: string, phone: boolean, start: () => void, drawn: () => void): () => void {
      if (!failed.has(address) && (acted || !phone || left > 0)) {
        left--;
        start();
        return () => {};
      }
      drawn();
      if (failed.has(address)) return () => {};
      waiting.add(start);
      return () => waiting.delete(start);
    },
    fail: (address: string) => void failed.add(address),
    act() {
      acted = true;
      const starts = [...waiting];
      waiting.clear();
      for (const start of starts) start();
    },
    newPage() {
      left = FIRST_STARTS;
      acted = false;
      failed.clear();
    },
  };
}

/** The starts of the page on the screen. */
export const imageStarts = createImageStarts();

/** An image that takes longer than this gets the scene in its place until it comes. */
export const LATE_MS = 400;

/**
 * Follows one image until it is decoded. `on` hears `late` at most once, then `shown` or `failed`. After the
 * returned function has run it hears nothing, so an image never shows in a box that has moved on to another film.
 */
export function followImage(decode: () => Promise<void>, on: (now: 'late' | 'shown' | 'failed') => void): () => void {
  let over = false;
  const late = setTimeout(() => on('late'), LATE_MS);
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
