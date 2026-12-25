/** The film images the app shows, and the sizes it asks for. No other kind or size has an address. */
export const IMAGE_SIZES = {
  poster: ['w154', 'w342'],
  backdrop: ['w780', 'w1280'],
} as const;

export type ImageKind = keyof typeof IMAGE_SIZES;
export type ImageSize = (typeof IMAGE_SIZES)[ImageKind][number];

export const isImageKind = (v: string): v is ImageKind => Object.hasOwn(IMAGE_SIZES, v);
export const isSizeOf = (kind: ImageKind, v: string): v is ImageSize => (IMAGE_SIZES[kind] as readonly string[]).includes(v);

/** The app's own address of an image. `tag` changes with the picture, so a browser never keeps an old one; the server does not read it. */
export const filmImageAddress = (filmId: string, kind: ImageKind, size: ImageSize, tag: string) => `/api/v1/film-images/${filmId}/${kind}/${size}?v=${tag}`;
