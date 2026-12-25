import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createImageStore, DAY_MS, DOWNLOADS_PER_10_MIN, DOWNLOADS_PER_DAY, MAX_DOWNLOADS, MAX_WAITING, MIN_FREE_BYTES, pictureKey, RETRY_AFTER_MS, type ImageRequest, type ImageStoreOptions } from '../store.ts';
import { fakeImage, imageAnswer, imageHost, type ImageHost } from './helpers.ts';

const MINUTE_MS = 60_000;
const START = Date.UTC(2027, 5, 1, 12);
let root: string;
let dir: string;
let t: number;
let lines: string[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cm-images-'));
  dir = join(root, 'tmdb-images');
  t = START;
  lines = [];
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const storeWith = (host: ImageHost, more: Partial<ImageStoreOptions> = {}) =>
  createImageStore({ dir, fetch: host as typeof fetch, now: () => t, freeBytes: async () => 2 * MIN_FREE_BYTES, log: (l) => void lines.push(l), ...more });
const want = (n: number, more: Partial<ImageRequest> = {}): ImageRequest => ({ filmId: `Q${n}`, kind: 'poster', size: 'w154', path: `/p${n}.jpg`, ...more });
const pictureOf = (r: ImageRequest) => pictureKey(r.filmId, r.kind, r.path);
const stored = () => (existsSync(dir) ? readdirSync(dir) : []);
const sizeOf = () => stored().reduce((sum, name) => sum + statSync(join(dir, name)).size, 0);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const hour = (n: number) => n * 60 * MINUTE_MS;

describe('one image', () => {
  it('is downloaded once, stored unchanged and read from the disk after that, also by a new process', async () => {
    const bytes = fakeImage('png', 5000);
    const host = imageHost(() => imageAnswer(bytes, 'image/png'));
    const store = storeWith(host);
    for (const s of [store, store, storeWith(host)]) expect(await s.image(want(1))).toEqual({ bytes: expect.anything(), type: 'image/png' });
    expect(host).toHaveBeenCalledTimes(1);
    expect(stored()).toHaveLength(1);
    expect(stored()[0]).toMatch(/^Q1-poster-[0-9a-f]{12}-w154-\d+$/);
    expect(sha(readFileSync(join(dir, stored()[0]!)))).toBe(sha(bytes));
  });

  it('20 requests at once make one download', async () => {
    const host = imageHost();
    const store = storeWith(host);
    const all = await Promise.all(Array.from({ length: 20 }, () => store.image(want(1))));
    expect(all.every((r) => 'bytes' in r)).toBe(true);
    expect(host).toHaveBeenCalledTimes(1);
  });

  it('is served for less than 150 days, then fetched again, and the old file goes', async () => {
    const host = imageHost();
    const store = storeWith(host);
    await store.image(want(1));
    const [first] = stored();
    t += 149 * DAY_MS;
    await store.image(want(1));
    expect(host).toHaveBeenCalledTimes(1);
    t += DAY_MS;
    await store.image(want(1));
    expect(host).toHaveBeenCalledTimes(2);
    expect(stored()).toHaveLength(1);
    expect(stored()[0]).not.toBe(first);
  });

  it('stored while the clock was ahead is fetched again when the clock is right', async () => {
    const host = imageHost();
    const store = storeWith(host);
    t += 400 * DAY_MS;
    await store.image(want(1));
    t = START;
    await store.image(want(1));
    expect(host).toHaveBeenCalledTimes(2);
    expect(stored()).toHaveLength(1);
  });

  it('of another path is never served', async () => {
    const host = imageHost((url) => imageAnswer(fakeImage('jpeg', 300, url.includes('new') ? 2 : 1)));
    const store = storeWith(host);
    await store.image(want(1));
    expect(await store.image(want(1, { path: '/new.jpg' }))).toMatchObject({ bytes: fakeImage('jpeg', 300, 2) });
    expect(host).toHaveBeenCalledTimes(2);
  });

  it('whose file is gone or spoiled is fetched again', async () => {
    const host = imageHost();
    const store = storeWith(host);
    await store.image(want(1));
    rmSync(dir, { recursive: true });
    expect(await store.image(want(1))).toMatchObject({ type: 'image/jpeg' });
    writeFileSync(join(dir, stored()[0]!), '<p>');
    expect(await store.image(want(1))).toMatchObject({ type: 'image/jpeg' });
    expect(host).toHaveBeenCalledTimes(3);
  });

  it('with a stored path that points elsewhere makes no request', async () => {
    const host = imageHost();
    expect(await storeWith(host).image(want(1, { path: '//other.host/x.jpg' }))).toEqual({ failure: 'refused' });
    expect(host).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });
});

describe('a failed download', () => {
  it.each([
    ['missing', () => new Response('', { status: 404 })],
    ['refused', () => imageAnswer(fakeImage(), 'text/html')],
    ['failed', () => new Response('', { status: 500 })],
  ] as const)('%s: leaves no file, and is tried again only after its wait', async (failure, answer) => {
    let well = false;
    const host = imageHost(() => (well ? imageAnswer() : answer()));
    const store = storeWith(host);
    for (let i = 0; i < 10; i++) expect(await store.image(want(1))).toEqual({ failure });
    expect(host).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual([]);
    well = true;
    t += RETRY_AFTER_MS[failure] - 1;
    expect(await store.image(want(1))).toEqual({ failure });
    t += 1;
    expect(await store.image(want(1))).toMatchObject({ type: 'image/jpeg' });
    expect(host).toHaveBeenCalledTimes(2);
  });

  it('writes one log line an hour while the host is down, without a film id', async () => {
    const store = storeWith(imageHost(() => Promise.reject(new TypeError('fetch failed'))));
    for (let n = 1; n <= 10; n++) await store.image(want(n));
    expect(lines).toEqual(['a film image could not be downloaded (failed)']);
    t += hour(1);
    await store.image(want(11));
    expect(lines).toHaveLength(2);
  });
});

describe('the limits on downloads', () => {
  it('has at most 4 open, 32 waiting, and refuses the rest', async () => {
    let open = 0;
    let most = 0;
    const host = imageHost(async () => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return imageAnswer();
    });
    const store = storeWith(host);
    const all = await Promise.all(Array.from({ length: 40 }, (_, n) => store.image(want(n + 1))));
    expect(most).toBe(MAX_DOWNLOADS);
    expect(host).toHaveBeenCalledTimes(MAX_DOWNLOADS + MAX_WAITING);
    expect(all.filter((r) => 'failure' in r)).toEqual(Array(40 - MAX_DOWNLOADS - MAX_WAITING).fill({ failure: 'busy' }));
    // The places are free again.
    expect(await store.image(want(99))).toMatchObject({ type: 'image/jpeg' });
  });

  it('counts downloads in 10 minutes and in a day, and none for a file on the disk', async () => {
    // Nothing is stored here, which keeps thousands of downloads quick.
    const host = imageHost();
    const store = storeWith(host, { freeBytes: async () => 0 });
    let n = 0;
    const ask = async (times: number) => {
      const seen = new Set<string>();
      for (let i = 0; i < times; i++) {
        const r = await store.image(want(++n));
        seen.add('failure' in r ? r.failure : 'image');
      }
      return [...seen];
    };
    expect(await ask(DOWNLOADS_PER_10_MIN)).toEqual(['image']);
    expect(await ask(1)).toEqual(['busy']);
    expect(host).toHaveBeenCalledTimes(DOWNLOADS_PER_10_MIN);
    for (let done = DOWNLOADS_PER_10_MIN; done < DOWNLOADS_PER_DAY; done += DOWNLOADS_PER_10_MIN) {
      t += 10 * MINUTE_MS;
      await ask(Math.min(DOWNLOADS_PER_10_MIN, DOWNLOADS_PER_DAY - done));
    }
    t += 10 * MINUTE_MS;
    expect(await ask(1)).toEqual(['busy']);
    expect(host).toHaveBeenCalledTimes(DOWNLOADS_PER_DAY);
    t += DAY_MS;
    expect(await ask(1)).toEqual(['image']);
  });

  it('does not count downloads from a time that the corrected clock has not reached', async () => {
    const store = storeWith(imageHost());
    t += DAY_MS;
    for (let n = 1; n <= DOWNLOADS_PER_10_MIN; n++) await store.image(want(n));
    t = START;
    expect(await store.image(want(999))).toMatchObject({ type: 'image/jpeg' });
  });

  it('serves a stored file also when the budget is used up', async () => {
    const host = imageHost();
    await storeWith(host).image(want(1));
    const store = storeWith(host, { freeBytes: async () => 0 });
    for (let n = 0; n < DOWNLOADS_PER_10_MIN; n++) await store.image(want(100 + n));
    expect(await store.image(want(500))).toEqual({ failure: 'busy' });
    expect(await store.image(want(1))).toMatchObject({ type: 'image/jpeg' });
  });
});

describe('the cap', () => {
  const CAP = 1024 * 1024;
  const big = () => imageHost(() => imageAnswer(fakeImage('jpeg', 100 * 1024)));

  it('is never passed, also between two writes, and the file used last stays', async () => {
    const seen: number[] = [];
    const store = storeWith(big(), {
      capBytes: CAP,
      write: async (file, bytes) => {
        await writeFile(file, bytes);
        seen.push(sizeOf());
      },
    });
    await store.image(want(1));
    for (let n = 2; n <= 30; n++) {
      t += DAY_MS;
      await store.image(want(1));
      await store.image(want(n));
      expect(sizeOf()).toBeLessThanOrEqual(CAP);
    }
    await Promise.all(Array.from({ length: 30 }, (_, i) => store.image(want(i + 100))));
    expect(seen).toHaveLength(60);
    expect(Math.max(...seen)).toBeLessThanOrEqual(CAP);
  });

  it('removes the longest unused files until 90% is left', async () => {
    const host = big();
    const store = storeWith(host, { capBytes: CAP });
    for (let n = 1; n <= 10; n++) {
      await store.image(want(n));
      t += DAY_MS;
    }
    await store.image(want(1));
    await store.image(want(11));
    expect(stored().map((name) => name.split('-')[0]).sort()).toEqual(['Q1', 'Q10', 'Q11', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9']);
  });

  it('counts the files of an earlier process, by their last use on the disk', async () => {
    const host = big();
    const first = storeWith(host, { capBytes: CAP });
    for (let n = 1; n <= 10; n++) await first.image(want(n));
    for (const name of stored()) utimesSync(join(dir, name), new Date(START), new Date(START - (name.startsWith('Q3-') ? 9 : 1) * DAY_MS));
    await storeWith(host, { capBytes: CAP }).image(want(11));
    expect(sizeOf()).toBeLessThanOrEqual(CAP);
    expect(stored().some((name) => name.startsWith('Q3-'))).toBe(false);
  });
});

describe('a full disk', () => {
  it.each([
    ['0.5 GB free', { freeBytes: async () => MIN_FREE_BYTES / 2 }, 'film images are not stored: less than 1 GB is free on the disk'],
    [
      'a write that finds no space',
      {
        write: async (file: string, bytes: Uint8Array) => {
          await writeFile(file, bytes.subarray(0, 100));
          throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
        },
      },
      'film images are not stored: ENOSPC',
    ],
  ])('%s: the image is served from memory, nothing is stored, one log line an hour', async (_name, more, line) => {
    const store = storeWith(imageHost(), more);
    for (let n = 1; n <= 10; n++) expect(await store.image(want(n))).toEqual({ bytes: fakeImage(), type: 'image/jpeg' });
    expect(stored()).toEqual([]);
    expect(lines).toEqual([line]);
    t += hour(1);
    await store.image(want(11));
    expect(lines).toHaveLength(2);
  });

  it('stores again as soon as there is room, and at exactly 1 GB free', async () => {
    let free = MIN_FREE_BYTES - 1;
    const store = storeWith(imageHost(), { freeBytes: async () => free });
    await store.image(want(1));
    expect(stored()).toHaveLength(0);
    free = MIN_FREE_BYTES;
    await store.image(want(1));
    expect(stored()).toHaveLength(1);
  });

  it('reads the free space of the real disk', async () => {
    const store = createImageStore({ dir, fetch: imageHost() as typeof fetch, log: (l) => void lines.push(l) });
    expect(await store.image(want(1))).toMatchObject({ type: 'image/jpeg' });
    // Stored, or refused because this disk is short of room: never an error of the read.
    if (stored().length === 0) expect(lines).toEqual([expect.stringContaining('less than 1 GB is free')]);
  });
});

describe('a write', () => {
  it('that is not finished is never served', async () => {
    let half!: () => void;
    let finish!: () => void;
    const halfway = new Promise<void>((r) => (half = r));
    const goOn = new Promise<void>((r) => (finish = r));
    const bytes = fakeImage('jpeg', 1000);
    const host = imageHost(() => imageAnswer(bytes));
    const slow = storeWith(host, {
      write: async (file, all) => {
        await writeFile(file, all.subarray(0, 500));
        half();
        await goOn;
        await writeFile(file, all);
      },
    });
    const first = slow.image(want(1));
    await halfway;
    expect(stored()).toEqual([expect.stringMatching(/\.tmp$/)]);
    finish();
    expect(await first).toMatchObject({ bytes });
    expect(stored()).toEqual([expect.not.stringMatching(/\.tmp$/)]);
  });

  it('that a stopped server left half done is removed and not served', async () => {
    const host = imageHost();
    await storeWith(host).image(want(1));
    const [name] = stored();
    rmSync(join(dir, name!));
    writeFileSync(join(dir, `${name}.tmp`), fakeImage('jpeg', 10));
    expect(await storeWith(host).image(want(1))).toEqual({ bytes: fakeImage(), type: 'image/jpeg' });
    expect(host).toHaveBeenCalledTimes(2);
    expect(stored()).toEqual([name]);
  });
});

describe('sweep', () => {
  it('keeps only fresh files of the wanted pictures, and touches nothing beside the folder', async () => {
    const store = storeWith(imageHost());
    await store.image(want(1));
    t += 151 * DAY_MS;
    for (const r of [want(2), want(2, { size: 'w342' }), want(2, { path: '/other.jpg' }), want(3)]) await store.image(r);
    writeFileSync(join(dir, 'Q9.tmp'), 'x');
    mkdirSync(join(dir, 'folder'));
    writeFileSync(join(root, 'beside'), 'x');
    expect(await store.sweep(new Set([want(1), want(2)].map(pictureOf)))).toBe(5);
    expect(stored().map((n) => n.split('-')[3])).toEqual(expect.arrayContaining(['w154', 'w342']));
    expect(stored().every((n) => n.startsWith(`${pictureOf(want(2))}-`))).toBe(true);
    expect(stored()).toHaveLength(2);
    expect(await store.sweep(new Set())).toBe(2);
    expect(stored()).toEqual([]);
    expect(readdirSync(root).sort()).toEqual(['beside', 'tmdb-images']);
  });

  it('does not store a download that was running, and makes no folder', async () => {
    let answer!: (r: Response) => void;
    const store = storeWith(imageHost(() => new Promise((r) => (answer = r))));
    const image = store.image(want(1));
    while (!answer) await new Promise((r) => setImmediate(r));
    expect(await store.sweep(new Set())).toBe(0);
    answer(imageAnswer());
    expect(await image).toMatchObject({ type: 'image/jpeg' });
    expect(existsSync(dir)).toBe(false);
  });

  it('does not store a download that still waited for its turn', async () => {
    const answers: Array<(r: Response) => void> = [];
    const store = storeWith(imageHost(() => new Promise((r) => answers.push(r))));
    const images = Array.from({ length: MAX_DOWNLOADS + 1 }, (_, n) => store.image(want(n + 1)));
    while (answers.length < MAX_DOWNLOADS) await new Promise((r) => setImmediate(r));
    await store.sweep(new Set());
    for (let n = 0; n <= MAX_DOWNLOADS; n++) {
      while (!answers[n]) await new Promise((r) => setImmediate(r));
      answers[n]!(imageAnswer());
    }
    expect(await Promise.all(images)).toHaveLength(MAX_DOWNLOADS + 1);
    expect(existsSync(dir)).toBe(false);
  });

  // Nothing is unreadable for root.
  it.skipIf(process.getuid?.() === 0)('fails when it cannot read the folder, and works again when it can', async () => {
    await storeWith(imageHost()).image(want(1));
    const host = imageHost();
    const store = storeWith(host);
    chmodSync(dir, 0o300);
    try {
      await expect(store.sweep(new Set())).rejects.toMatchObject({ code: 'EACCES' });
      expect(await store.image(want(2))).toMatchObject({ type: 'image/jpeg' });
      expect(lines).toEqual([expect.stringMatching(/not stored: EACCES/)]);
    } finally {
      chmodSync(dir, 0o700);
    }
    expect(stored()).toHaveLength(1);
    expect(await store.sweep(new Set())).toBe(1);
    expect(stored()).toEqual([]);
  });
});
