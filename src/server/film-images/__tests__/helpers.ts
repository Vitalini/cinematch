import { vi } from 'vitest';

const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Invented bytes that start like an image and hold no picture. `seed` makes them differ. */
export function fakeImage(type: 'jpeg' | 'png' = 'jpeg', size = 300, seed = 1): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size).map((_, i) => (i * 7 + seed * 31) % 251);
  bytes.set(type === 'jpeg' ? JPEG : PNG);
  return bytes;
}

export const imageAnswer = (bytes = fakeImage(), type = 'image/jpeg', headers: Record<string, string> = {}) => new Response(bytes, { headers: { 'content-type': type, ...headers } });

/** An image host that never leaves the process: it answers every address with `answer`. */
export function imageHost(answer: (url: string) => Response | Promise<Response> = () => imageAnswer()) {
  return vi.fn(async (url: string | URL | Request, _init?: RequestInit) => answer(String(url)));
}
export type ImageHost = ReturnType<typeof imageHost>;
