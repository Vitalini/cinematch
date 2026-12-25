import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rename, rm, statfs, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheDir } from '../../data/cache-root.ts';
import { fixtureFetchFromEnv } from '../../data/fixture-fetch.ts';
import { TMDB_REFRESH_DAYS } from '../../data/tmdb/client.ts';
import type { ImageKind, ImageSize } from '../../data/tmdb/image-address.ts';
import { fetchImage, imageType, imageUrl, type Download, type ImageBytes, type ImageFailure } from '../../data/tmdb/images.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const IMAGE_CAP_BYTES = 512 * 1024 * 1024;
/** A write over the cap removes the files used longest ago until this part of the cap is left. */
const KEEP_PART = 0.9;
export const MIN_FREE_BYTES = 1024 ** 3;
export const MAX_DOWNLOADS = 4;
export const MAX_WAITING = 32;
/** Downloads of the whole server, so nobody can copy the catalogue's images through it. */
export const DOWNLOADS_PER_10_MIN = 240;
export const DOWNLOADS_PER_DAY = 3_000;
/** How long a failed image is not asked for again. */
export const RETRY_AFTER_MS: Record<ImageFailure, number> = { missing: DAY_MS, refused: DAY_MS, failed: 10 * MINUTE_MS };

/** A short hash of a TMDB path: it names the picture and does not show the path. */
export const pathTag = (path: string) => createHash('sha256').update(path).digest('hex').slice(0, 12);

/** One picture of a film, in every size. */
export const pictureKey = (filmId: string, kind: ImageKind, path: string) => `${filmId}-${kind}-${pathTag(path)}`;

export interface ImageRequest {
  filmId: string;
  kind: ImageKind;
  size: ImageSize;
  /** The path of the film's row. */
  path: string;
}

/** `busy`: a limit on downloads is reached. */
export type StoredImage = Download | { failure: 'busy' };

export interface ImageStore {
  /** The image from the disk, else from the image host. */
  image(request: ImageRequest): Promise<StoredImage>;
  /**
   * Deletes every file that is too old or not of a picture in `wanted` (`pictureKey`), and all that
   * is no image file of ours. A download that runs or waits meanwhile is not stored. Resolves the number of
   * deleted files.
   */
  sweep(wanted: ReadonlySet<string>): Promise<number>;
}

export interface ImageStoreOptions {
  dir: string;
  fetch: typeof fetch;
  now?: () => number;
  freeBytes?: (dir: string) => Promise<number>;
  write?: (file: string, bytes: Uint8Array) => Promise<void>;
  capBytes?: number;
  log?: (line: string) => void;
}

/** `<film>-<kind>-<tag>-<size>-<day of the download, counted from 1970>`. */
const FILE_NAME = /^((Q[1-9]\d*-(?:poster|backdrop)-[0-9a-f]{12})-w\d+)-(\d+)$/;
const TEMPORARY = '.tmp';

interface StoredFile {
  name: string;
  picture: string;
  day: number;
  size: number;
  usedAt: number;
}

const freeOnDisk = async (dir: string) => {
  const s = await statfs(dir);
  return s.bavail * s.bsize;
};

/** Keeps downloaded images in one folder that no other process writes to. */
export function createImageStore(opts: ImageStoreOptions): ImageStore {
  const { dir, now = Date.now, freeBytes = freeOnDisk, write = writeFile, capBytes = IMAGE_CAP_BYTES, log = (line) => console.warn(`[cinematch] ${line}`) } = opts;
  const files = new Map<string, StoredFile>();
  const running = new Map<string, Promise<StoredImage>>();
  const failures = new Map<string, { failure: ImageFailure; until: number }>();
  const logged = new Map<string, number>();
  const waiting: Array<() => void> = [];
  let started: number[] = [];
  let active = 0;
  let total = 0;
  let sweeps = 0;
  let scanned: Promise<void> | null = null;
  let lastChange: Promise<unknown> = Promise.resolve();

  const today = () => Math.floor(now() / DAY_MS);
  /** A day still to come means that the clock was wrong, so the age is unknown. */
  const tooOld = (file: StoredFile) => file.day > today() || today() - file.day >= TMDB_REFRESH_DAYS;

  function logHourly(line: string): void {
    if (now() - (logged.get(line) ?? -Infinity) < HOUR_MS) return;
    logged.set(line, now());
    log(line);
  }

  /** One change of the folder at a time, so the size never passes the cap between two of them. */
  function alone<T>(change: () => Promise<T>): Promise<T> {
    const next = lastChange.then(change);
    lastChange = next.catch(() => undefined);
    return next;
  }

  function add(key: string, file: StoredFile): void {
    files.set(key, file);
    total += file.size;
  }
  function forget(key: string, file: StoredFile): void {
    if (files.get(key) !== file) return;
    files.delete(key);
    total -= file.size;
  }
  async function remove(key: string, file: StoredFile): Promise<void> {
    await rm(join(dir, file.name), { force: true });
    forget(key, file);
  }

  /** The names in the folder, none when it does not exist. A folder that cannot be read is an error: a sweep must not pass for done. */
  const names = () =>
    readdir(dir).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return [];
      throw err;
    });

  /** Reads the folder once; from then on `files` follows it. After a failure the next call tries again. */
  const scan = () =>
    (scanned ??= (async () => {
      for (const name of await names()) {
        if (name.endsWith(TEMPORARY)) await rm(join(dir, name), { force: true }).catch(() => undefined);
        const match = FILE_NAME.exec(name);
        const info = match && (await lstat(join(dir, name)).catch(() => null));
        if (!match || !info?.isFile()) continue;
        const [, key, picture, day] = match as unknown as [string, string, string, string];
        const file = { name, picture, day: Number(day), size: info.size, usedAt: info.mtimeMs };
        const twin = files.get(key);
        // Two days of one image: a removal failed earlier. Only the newer one is served, and the next sweep deletes the other.
        if (twin && twin.day > file.day) continue;
        if (twin) forget(key, twin);
        add(key, file);
      }
    })().catch((err: unknown) => {
      scanned = null;
      throw err;
    }));

  async function read(key: string): Promise<Download | null> {
    const file = files.get(key);
    if (!file || tooOld(file)) return null;
    const bytes = await readFile(join(dir, file.name)).catch(() => null);
    const type = bytes && imageType(bytes);
    if (!type) {
      forget(key, file);
      return null;
    }
    if (now() - file.usedAt >= DAY_MS) {
      file.usedAt = now();
      const used = new Date(file.usedAt);
      await utimes(join(dir, file.name), used, used).catch(() => undefined);
    }
    return { bytes, type };
  }

  async function makeRoom(size: number): Promise<void> {
    if (total + size <= capBytes) return;
    const oldestUse = [...files].sort(([, a], [, b]) => a.usedAt - b.usedAt);
    for (const [key, file] of oldestUse) {
      if (total + size <= capBytes * KEEP_PART) break;
      await remove(key, file);
    }
  }

  /** Stores a download under its final name in one step. Without room on the disk it stores nothing. */
  async function save(key: string, picture: string, bytes: ImageBytes): Promise<void> {
    const file: StoredFile = { name: `${key}-${today()}`, picture, day: today(), size: bytes.length, usedAt: now() };
    const temporary = join(dir, file.name + TEMPORARY);
    try {
      await mkdir(dir, { recursive: true });
      await scan();
      if ((await freeBytes(dir)) < MIN_FREE_BYTES) return logHourly('film images are not stored: less than 1 GB is free on the disk');
      const old = files.get(key);
      if (old) await remove(key, old);
      await makeRoom(file.size);
      await write(temporary, bytes);
      await rename(temporary, join(dir, file.name));
      add(key, file);
    } catch (err) {
      await rm(temporary, { force: true }).catch(() => undefined);
      logHourly(`film images are not stored: ${(err as NodeJS.ErrnoException).code ?? 'the write failed'}`);
    }
  }

  /** Counts a download, or says no when too many wait or ran lately. */
  function admit(): boolean {
    if (active >= MAX_DOWNLOADS && waiting.length >= MAX_WAITING) return false;
    const t = now();
    started = started.filter((at) => at <= t && t - at < DAY_MS);
    if (started.length >= DOWNLOADS_PER_DAY || started.filter((at) => t - at < 10 * MINUTE_MS).length >= DOWNLOADS_PER_10_MIN) return false;
    started.push(t);
    return true;
  }

  async function inTurn<T>(run: () => Promise<T>): Promise<T> {
    if (active < MAX_DOWNLOADS) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await run();
    } finally {
      // The place goes straight to the next in line.
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  function remember(key: string, failure: ImageFailure): void {
    const t = now();
    for (const [k, f] of failures) if (f.until <= t) failures.delete(k);
    failures.set(key, { failure, until: t + RETRY_AFTER_MS[failure] });
    if (failure !== 'missing') logHourly(`a film image could not be downloaded (${failure})`);
  }

  async function load(key: string, { filmId, kind, size, path }: ImageRequest): Promise<StoredImage> {
    // Taken before the first wait: a sweep also stops a download that has not started yet.
    const sweepsBefore = sweeps;
    // A folder that cannot be read stores nothing (`save`); the image still shows.
    await scan().catch(() => undefined);
    const stored = await read(key);
    if (stored) return stored;
    const url = imageUrl(size, path);
    if (!url) return { failure: 'refused' };
    const before = failures.get(key);
    if (before && before.until > now()) return { failure: before.failure };
    if (!admit()) return { failure: 'busy' };
    return inTurn(async () => {
      const result = await fetchImage(url, opts.fetch);
      if ('failure' in result) remember(key, result.failure);
      else await alone(async () => void (sweeps === sweepsBefore && (await save(key, pictureKey(filmId, kind, path), result.bytes))));
      return result;
    });
  }

  return {
    image(request) {
      const key = `${pictureKey(request.filmId, request.kind, request.path)}-${request.size}`;
      let run = running.get(key);
      if (!run) {
        run = load(key, request).finally(() => running.delete(key));
        running.set(key, run);
      }
      return run;
    },
    sweep(wanted) {
      sweeps++;
      return alone(async () => {
        await scan();
        const keep = new Set<string>();
        for (const [key, file] of files) {
          if (wanted.has(file.picture) && !tooOld(file)) keep.add(file.name);
          else forget(key, file);
        }
        const leaving = (await names()).filter((name) => !keep.has(name));
        for (const name of leaving) await rm(join(dir, name), { recursive: true, force: true });
        return leaving.length;
      });
    },
  };
}

/** One store per process: Next.js may evaluate this module once per route bundle. */
const shared = globalThis as { [key: symbol]: ImageStore | undefined };
const SHARED = Symbol.for('cinematch.film-images');

export const filmImageStore = (): ImageStore => (shared[SHARED] ??= createImageStore({ dir: cacheDir('tmdb-images'), fetch: fixtureFetchFromEnv() ?? fetch }));
