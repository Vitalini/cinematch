import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/index.ts';
import { createImageStarts, FIRST_STARTS, followImage, imageSize, LATE_MS, LOADS_AT_ONCE } from '../film-image.ts';
import { FilmImages } from '../FilmImages.tsx';

describe('the file for a place', () => {
  it.each([
    ['the open film, 390', 390, 347, 'w780', 'w1280'],
    ['the open film, 1440', 979, 540, 'w1280', 'w1280'],
    ['a taste row, 390', 350, 225, 'w780', 'w780'],
    ['a taste row, 1440', 385, 265, 'w780', 'w1280'],
    ['a saved row, 390', 350, 232, 'w780', 'w780'],
    ['a saved row, 1440', 589, 275, 'w780', 'w1280'],
  ])('%s', (_place, width, height, once, twice) => {
    expect([1, 2, 3].map((density) => imageSize('backdrop', width, height, density))).toEqual([once, twice, twice]);
  });

  it.each([
    ['a choice, 390', 52, 78, 'w154', 'w154'],
    ['a choice, 640', 62, 93, 'w154', 'w154'],
    ['a choice, 1440', 48, 72, 'w154', 'w154'],
    ['a row, 390', 60, 90, 'w154', 'w154'],
    ['a row, 1440', 68, 102, 'w154', 'w154'],
    ['the detail, 390', 76, 114, 'w154', 'w154'],
    ['the detail, 1440', 104, 156, 'w154', 'w342'],
  ])('%s', (_place, width, height, once, twice) => {
    expect([1, 2, 3].map((density) => imageSize('poster', width, height, density))).toEqual([once, twice, twice]);
  });
});

describe('the images that start', () => {
  /** Asks for an image that is there at once, or with `slow` for one that never comes. */
  const asked = (starts: ReturnType<typeof createImageStarts>, address: string, phone = true, slow = false) => {
    const [start, drawn] = [vi.fn((done: () => void) => void (slow || done())), vi.fn()];
    const leave = starts.ask(address, phone, start, drawn);
    return { start, drawn, leave };
  };

  it('are six on a phone, and the others start at the first act', () => {
    const starts = createImageStarts();
    const first = Array.from({ length: FIRST_STARTS }, (_, i) => asked(starts, `/${i}`));
    for (const { start, drawn } of first) expect([start.mock.calls.length, drawn.mock.calls.length]).toEqual([1, 0]);
    const [seventh, gone] = [asked(starts, '/6'), asked(starts, '/7')];
    expect([seventh.start.mock.calls.length, seventh.drawn.mock.calls.length]).toEqual([0, 1]);
    gone.leave();
    starts.act();
    starts.act();
    expect(seventh.start).toHaveBeenCalledTimes(1);
    expect(gone.start).not.toHaveBeenCalled();
    expect(asked(starts, '/8').start).toHaveBeenCalledTimes(1);

    starts.newPage();
    expect(Array.from({ length: FIRST_STARTS + 1 }, (_, i) => asked(starts, `/${i}`).start.mock.calls.length)).toEqual([1, 1, 1, 1, 1, 1, 0]);
  });

  it('have no limit on a wider screen', () => {
    const starts = createImageStarts();
    for (let i = 0; i <= FIRST_STARTS; i++) expect(asked(starts, `/${i}`, false).start).toHaveBeenCalled();
  });

  it('are four at a time, and each one that ends or leaves lets the next in line start', () => {
    vi.useFakeTimers();
    const starts = createImageStarts();
    const all = Array.from({ length: LOADS_AT_ONCE + 4 }, (_, i) => asked(starts, `/${i}`, false, true));
    const started = () => all.flatMap(({ start }, i) => (start.mock.calls.length ? [i] : []));
    expect(started()).toEqual([0, 1, 2, 3]);
    const done = all[0]!.start.mock.calls[0]![0];
    done();
    done();
    expect(started()).toEqual([0, 1, 2, 3, 4]);
    all[5]!.leave();
    all[1]!.leave();
    expect(started()).toEqual([0, 1, 2, 3, 4, 6]);
    // The one still in line gets its scene as soon as a late image does.
    vi.advanceTimersByTime(LATE_MS);
    expect(all.flatMap(({ drawn }, i) => (drawn.mock.calls.length ? [i] : []))).toEqual([7]);
    vi.useRealTimers();
  });

  it('do not start again after a failure, until the next page', () => {
    const starts = createImageStarts();
    starts.fail('/a');
    const again = asked(starts, '/a');
    starts.act();
    expect([again.start.mock.calls.length, again.drawn.mock.calls.length]).toEqual([0, 1]);
    starts.newPage();
    expect(asked(starts, '/a').start).toHaveBeenCalled();
  });
});

describe('an image on its way', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const follow = () => {
    let resolve!: () => void;
    let reject!: (err: Error) => void;
    const decoded = new Promise<void>((yes, no) => ([resolve, reject] = [yes, no]));
    const on = vi.fn();
    const leave = followImage(() => decoded, on);
    return { resolve, reject, leave, heard: () => on.mock.calls.flat() };
  };

  it('shows with no scene before it when it is fast, and after the scene when it is late', async () => {
    const [fast, late] = [follow(), follow()];
    await vi.advanceTimersByTimeAsync(LATE_MS - 1);
    fast.resolve();
    await vi.advanceTimersByTimeAsync(LATE_MS);
    expect(fast.heard()).toEqual(['shown']);
    expect(late.heard()).toEqual(['late']);
    late.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(late.heard()).toEqual(['late', 'shown']);
  });

  it('gives way at once when it fails', async () => {
    const image = follow();
    image.reject(new Error('404'));
    await vi.advanceTimersByTimeAsync(LATE_MS);
    expect(image.heard()).toEqual(['failed']);
  });

  it('is not shown for film A after the box has moved to film B', async () => {
    const [a, b] = [follow(), follow()];
    a.leave();
    a.resolve();
    b.resolve();
    await vi.advanceTimersByTimeAsync(LATE_MS);
    expect(a.heard()).toEqual([]);
    expect(b.heard()).toEqual(['shown']);
  });
});

describe('the credit', () => {
  const page = createElement('main', null, 'x');
  it('is not there, and nothing else is added, while images are off', () => {
    expect(renderToStaticMarkup(createElement(FilmImages, { on: false, logo: false, children: page }))).toBe('<main>x</main>');
  });

  it('has the logo, the link and the words TMDB asks for', () => {
    expect(t.about.tmdb).toBe('This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.');
    const html = renderToStaticMarkup(createElement(FilmImages, { on: true, logo: true, children: page }));
    expect(html).toContain('<img src="/tmdb-logo.svg" alt="TMDB"/>');
    expect(html).toContain('<a href="/about">Film images from TMDB</a>');
    expect(html.split(t.about.tmdb)).toHaveLength(2);
  });
});
