import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeImage, imageAnswer, imageHost } from '../../../server/film-images/__tests__/helpers.ts';
import { filmImageAddress, isImageKind, isSizeOf } from '../image-address.ts';
import { fetchImage, IMAGE_MAX_BYTES, IMAGE_TIMEOUT_MS, imageType, imageUrl } from '../images.ts';

const URL_ = 'https://image.tmdb.org/t/p/w154/x.jpg';
afterEach(() => vi.useRealTimers());

describe('the address of an image', () => {
  it('is the fixed host, a listed size and the stored path', () => {
    expect(imageUrl('w154', '/aB_9-x.jpg')).toBe('https://image.tmdb.org/t/p/w154/aB_9-x.jpg');
    expect(filmImageAddress('Q1', 'poster', 'w154', 'abc')).toBe('/api/v1/film-images/Q1/poster/w154?v=abc');
  });
  it.each(['//other.host/x.jpg', '/../x.jpg', '/a/b.jpg', '/%2e%2e.jpg', '/x.svg', '@other.host/x.jpg', '.other.host/x.jpg', 'https://other.host/x.jpg', '/x.jpg?a', '/x.jpg#a', '/x\\y.jpg', '', null])('%j has none', (path) => {
    expect(imageUrl('w154', path)).toBeNull();
  });
  it('knows only the listed kinds and sizes', () => {
    expect(['poster', 'backdrop', 'logo', 'toString', '__proto__'].filter(isImageKind)).toEqual(['poster', 'backdrop']);
    expect(['w154', 'w342', 'w780', 'original', 'w92', 'length'].filter((s) => isSizeOf('poster', s))).toEqual(['w154', 'w342']);
  });
});

describe('a download', () => {
  it.each([
    ['jpeg', 'image/jpeg'],
    ['png', 'image/png'],
  ] as const)('gives the bytes of a %s unchanged', async (kind, type) => {
    const bytes = fakeImage(kind);
    expect(await fetchImage(URL_, imageHost(() => imageAnswer(bytes, `${type}; charset=binary`)))).toEqual({ bytes, type });
  });

  it('says who asks, and sends no cookie, referrer or token', async () => {
    const host = imageHost();
    await fetchImage(URL_, host);
    const [url, init] = host.mock.calls[0]!;
    expect(url).toBe(URL_);
    const headers = new Headers(init!.headers);
    expect([...headers.keys()].sort()).toEqual(['accept', 'user-agent']);
    expect(headers.get('user-agent')).toMatch(/^CineMatch\/\d+\.\d+\.\d+ \(.*https:\/\/github\.com\/.+\)/);
    expect(init).toMatchObject({ redirect: 'manual', credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it.each([
    ['HTML with an image type', () => imageAnswer(new TextEncoder().encode('<!doctype html><p>no') as Uint8Array<ArrayBuffer>), 'refused'],
    ['an SVG', () => imageAnswer(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>') as Uint8Array<ArrayBuffer>, 'image/svg+xml'), 'refused'],
    ['a WebP', () => imageAnswer(new TextEncoder().encode('RIFF0000WEBPVP8 ') as Uint8Array<ArrayBuffer>, 'image/webp'), 'refused'],
    ['a JPEG with an HTML type', () => imageAnswer(fakeImage(), 'text/html'), 'refused'],
    ['a JPEG with a PNG type', () => imageAnswer(fakeImage(), 'image/png'), 'refused'],
    ['a JPEG without a type', () => new Response(fakeImage()), 'refused'],
    ['no bytes', () => imageAnswer(new Uint8Array(0)), 'refused'],
    ['one byte too many with a false length', () => imageAnswer(fakeImage('jpeg', IMAGE_MAX_BYTES + 1), 'image/jpeg', { 'content-length': '300' }), 'refused'],
    ['a redirect', () => new Response(null, { status: 302, headers: { location: 'https://other.host/x.jpg' } }), 'refused'],
    ['403', () => new Response('no', { status: 403 }), 'refused'],
    ['404', () => new Response('<p>no', { status: 404, headers: { 'content-type': 'text/html' } }), 'missing'],
    ['429', () => new Response('', { status: 429 }), 'failed'],
    ['500', () => new Response('', { status: 500 }), 'failed'],
    ['a network error', () => Promise.reject(new TypeError('fetch failed')), 'failed'],
  ] as const)('%s gives no image, after one request', async (_name, answer, failure) => {
    const host = imageHost(answer);
    expect(await fetchImage(URL_, host)).toEqual({ failure });
    expect(host).toHaveBeenCalledTimes(1);
  });

  it('takes a file of exactly 2 MB', async () => {
    expect(await fetchImage(URL_, imageHost(() => imageAnswer(fakeImage('jpeg', IMAGE_MAX_BYTES))))).toMatchObject({ type: 'image/jpeg' });
  });

  it('stops reading an endless answer', async () => {
    let sent = 0;
    const part = fakeImage('jpeg', 64 * 1024);
    const endless = new ReadableStream({ pull: (c) => (sent++, c.enqueue(part)) });
    expect(await fetchImage(URL_, imageHost(() => new Response(endless, { headers: { 'content-type': 'image/jpeg' } })))).toEqual({ failure: 'refused' });
    expect(sent).toBeLessThan(40);
  });

  it.each([
    ['before the first byte', () => new Promise<Response>(() => {})],
    ['in the middle of the file', () => new Response(new ReadableStream({ start: (c) => c.enqueue(fakeImage()) }), { headers: { 'content-type': 'image/jpeg' } })],
  ])('ends after 8 seconds when the host stops %s', async (_name, answer) => {
    vi.useFakeTimers();
    let result: unknown;
    const host = imageHost(answer);
    void fetchImage(URL_, host).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(IMAGE_TIMEOUT_MS - 1);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toEqual({ failure: 'failed' });
    expect(host.mock.calls[0]![1]!.signal!.aborted).toBe(true);
  });

  it('follows no redirect with the real fetch either', async () => {
    const paths: string[] = [];
    const server = createServer((req, res) => {
      paths.push(req.url!);
      if (req.url === '/elsewhere') return void res.writeHead(200, { 'content-type': 'image/jpeg' }).end(fakeImage());
      res.writeHead(302, { location: '/elsewhere' }).end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/first`;
      expect(await fetchImage(local, fetch)).toEqual({ failure: 'refused' });
      expect(paths).toEqual(['/first']);
    } finally {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
  });
});

it('the type comes from the first bytes', () => {
  expect([fakeImage(), fakeImage('png'), new Uint8Array([0xff, 0xd8]), new Uint8Array(0)].map(imageType)).toEqual(['image/jpeg', 'image/png', null, null]);
});
