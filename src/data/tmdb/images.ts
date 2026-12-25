import { defaultUserAgent } from '../wikidata/client.ts';
import { tmdbImagePath } from './client.ts';
import type { ImageSize } from './image-address.ts';

const IMAGE_ROOT = 'https://image.tmdb.org/t/p/';
/** The time of a whole download, not of its first byte. */
export const IMAGE_TIMEOUT_MS = 8_000;
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;

export type ImageBytes = Uint8Array<ArrayBuffer>;
export type ImageType = 'image/jpeg' | 'image/png';
/**
 * Why a download gave no image: the host does not have the file, its answer is no image we accept,
 * or it did not answer well this time.
 */
export type ImageFailure = 'missing' | 'refused' | 'failed';
export type Download = { bytes: ImageBytes; type: ImageType } | { failure: ImageFailure };

/** The address of a stored path on the image host, or null when the path is not a plain JPEG or PNG name. */
export function imageUrl(size: ImageSize, storedPath: unknown): string | null {
  const path = tmdbImagePath(storedPath);
  if (!path) return null;
  const address = `${IMAGE_ROOT}${size}${path}`;
  // The parsed address must be the one that was built: nothing in it may move the host or the folder.
  return new URL(address).href === address ? address : null;
}

const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const startsWith = (bytes: Uint8Array, signature: readonly number[]) => signature.every((b, i) => bytes[i] === b);

/** The type that the first bytes show, whatever a header says. */
export const imageType = (bytes: Uint8Array): ImageType | null => (startsWith(bytes, JPEG) ? 'image/jpeg' : startsWith(bytes, PNG) ? 'image/png' : null);

async function download(url: string, doFetch: typeof fetch, signal: AbortSignal): Promise<Download> {
  const res = await doFetch(url, {
    headers: { 'User-Agent': defaultUserAgent(), Accept: 'image/jpeg, image/png' },
    redirect: 'manual',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal,
  });
  if (res.status === 404 || res.status === 410) return { failure: 'missing' };
  if (res.status === 429 || res.status >= 500) return { failure: 'failed' };
  if (res.status !== 200 || !res.body) return { failure: 'refused' };

  const chunks: Uint8Array[] = [];
  let size = 0;
  for (const reader = res.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > IMAGE_MAX_BYTES) return { failure: 'refused' };
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  const type = imageType(bytes);
  const told = res.headers.get('content-type')?.split(';')[0]!.trim().toLowerCase();
  return type && type === told ? { bytes, type } : { failure: 'refused' };
}

/** Downloads one image: no redirect, a limit on time and size, and only JPEG or PNG by header and by content. Never throws. */
export async function fetchImage(url: string, doFetch: typeof fetch): Promise<Download> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), IMAGE_TIMEOUT_MS);
  // Raced, so the limit also holds when the connection does not react to the signal.
  const late = new Promise<Download>((resolve) => stop.signal.addEventListener('abort', () => resolve({ failure: 'failed' })));
  try {
    return await Promise.race([download(url, doFetch, stop.signal), late]);
  } catch {
    return { failure: 'failed' };
  } finally {
    clearTimeout(timer);
    // Closes the connection of an answer that was refused before its end.
    stop.abort();
  }
}
