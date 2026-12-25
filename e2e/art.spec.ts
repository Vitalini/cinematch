import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { SCENE_FAMILIES } from '../src/art/palettes.ts';
import type { ArtFilm, ArtSize } from '../src/components/film-art.ts';

/** The cost of the film scenes and the behaviour of their box, on a page of its own with the app's styles. */
const root = new URL('../', import.meta.url);
const styles = ['tokens', 'base', 'cards'].map((name) => readFileSync(new URL(`src/styles/${name}.css`, root), 'utf8')).join('\n');

/** What the bundle puts on `window`. */
type Art = {
  show(films: ArtFilm[], size: ArtSize, height: number): void;
  /** The time to build the scene, in yardsticks: a fixed piece of the same kind of work, timed turn by turn with it. */
  buildCost(film: ArtFilm): { family: string; cost: number; ms: number };
  measure(film: ArtFilm): Promise<{ family: string; decode: number; paint: number; bytes: number }>;
};
declare global {
  interface Window {
    art: Art;
  }
}

const ENTRY = `
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sceneFor, sceneSvg } from './src/art/scene.ts';
import { FilmArt } from './src/components/FilmArt.tsx';

const root = createRoot(document.querySelector('main'));
const build = (film) => {
  const scene = sceneFor({ id: film.id, genre: film.primaryGenre, look: film.look });
  return { scene, svg: sceneSvg(scene, 'full') };
};
// 400 shapes of a few numbers each, written into one text: about what one scene is.
const yardstick = () => {
  const parts = [];
  for (let i = 0; i < 400; i++) parts.push('<path d="M' + (Math.sin(i) * 640).toFixed(1) + ' ' + (Math.cos(i) * 360).toFixed(1) + 'L' + Math.sqrt(i).toFixed(1) + ' ' + i + '"/>');
  return parts.join('');
};
// Ten at once, as the clock of a page ticks in steps of 0.1 ms.
const timed = (work) => {
  const start = performance.now();
  let length = 0;
  for (let i = 0; i < 10; i++) length += work().length;
  if (!length) throw new Error('nothing was built');
  return (performance.now() - start) / 10;
};
window.art = {
  show: (films, size, height) => root.render(films.map((film) => createElement('div', { key: film.id, className: 'slot', style: { height } }, createElement(FilmArt, { film, size })))),
  buildCost(film) {
    // The best of ten turns: a turn that another process interrupted counts for neither.
    const turns = Array.from({ length: 10 }, () => [timed(() => build(film).svg), timed(yardstick)]);
    const [ms, one] = [0, 1].map((i) => Math.min(...turns.map((turn) => turn[i])));
    return { family: build(film).scene.family, cost: ms / one, ms };
  },
  async measure(film) {
    const { scene, svg } = build(film);
    const built = performance.now();
    const img = new Image();
    img.src = 'data:image/svg+xml,' + svg.replaceAll('"', "'").replaceAll('#', '%23');
    await img.decode();
    const decoded = performance.now();
    // An SVG image is turned into pixels when it is painted: draw it at the size of the open film and read a pixel.
    const canvas = document.createElement('canvas');
    canvas.width = 780;
    canvas.height = 694;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(img, 0, 0, 1234, 694);
    context.getImageData(0, 0, 1, 1);
    return { family: scene.family, decode: decoded - built, paint: performance.now() - decoded, bytes: svg.length };
  },
};
`;

let bundle = '';
test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: ENTRY, resolveDir: root.pathname, loader: 'js' },
    bundle: true, write: false, minify: true, format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  });
  bundle = result.outputFiles[0]!.text;
});

async function openArt(page: Page) {
  await page.route('**/art-check', (route) =>
    route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en" data-theme="dark"><meta name="viewport" content="width=device-width"><style>${styles} .slot { margin-bottom: 15px }</style><main></main></html>` }));
  await page.goto('/art-check');
  await page.addScriptTag({ content: bundle });
}

const GENRES = ['science_fiction', 'crime', 'romance', 'fantasy', 'western', 'documentary', 'drama', 'music', 'family', 'thriller', 'history', 'comedy'];
/** Films with much in the air: their pictures are the largest. */
const films = (count: number): ArtFilm[] =>
  Array.from({ length: count }, (_, i) => ({ id: `Q${i * 7919 + 13}`, genres: [GENRES[i % GENRES.length]!], primaryGenre: GENRES[i % GENRES.length]!, look: { tone: 4, pace: 3, intensity: 5, complexity: 5 } }));

const box = (page: Page) => page.getByTestId('film-art');

// A scene is built while a list scrolls, so it must stay a small piece of work. In milliseconds on a page that is slowed
// down, one break of the processor counted as the worst film, so the bound is relative: see `buildCost`.
test('a scene costs at most 10 yardsticks to build', async ({ page }) => {
  await openArt(page);
  // The first pictures also pay for the start of the page's own code.
  for (const film of films(12)) await page.evaluate((f) => window.art.buildCost(f), film);
  const rows: ReturnType<Art['buildCost']>[] = [];
  for (const film of films(96)) rows.push(await page.evaluate((f) => window.art.buildCost(f), film));
  rows.sort((a, b) => a.cost - b.cost);
  const [middle, worst] = [rows[rows.length / 2]!, rows.at(-1)!];
  console.log(`build: middle ${middle.cost.toFixed(2)} yardsticks, worst ${worst.cost.toFixed(2)} (${worst.family}, ${worst.ms.toFixed(2)} ms)`);
  expect(new Set(rows.map((r) => r.family)).size).toBe(SCENE_FAMILIES.length);
  expect(worst.cost).toBeLessThanOrEqual(10);
});

test('a scene is decoded in 100 ms on a phone that is four times slower', async ({ page }) => {
  await openArt(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.evaluate((film) => window.art.measure(film), films(1)[0]!);
  const rows: Awaited<ReturnType<Art['measure']>>[] = [];
  for (const film of films(96)) rows.push(await page.evaluate((f) => window.art.measure(f), film));
  const worst = (key: 'decode' | 'paint' | 'bytes') => [...rows].sort((a, b) => b[key] - a[key])[0]!;
  const middle = (key: 'decode' | 'paint') => [...rows].sort((a, b) => a[key] - b[key])[rows.length / 2]![key].toFixed(1);
  console.log((['decode', 'paint'] as const).map((key) => `${key}: middle ${middle(key)} ms, worst ${worst(key)[key].toFixed(1)} ms (${worst(key).family})`).join('; '), `; largest ${worst('bytes').bytes} bytes (${worst('bytes').family})`);
  expect(worst('decode').decode).toBeLessThanOrEqual(100);
});

test('30 rows draw only what is near the screen, in at most 400 KB, and no box changes its size', async ({ page }) => {
  await openArt(page);
  await page.evaluate((f) => window.art.show(f, 'row', 207), films(30));
  await expect(box(page)).toHaveCount(30);
  await expect(box(page).first().locator('img')).toHaveAttribute('alt', '');
  const state = () => page.evaluate(() => {
    const images = [...document.querySelectorAll<HTMLImageElement>('.film-art img')];
    return { drawn: images.length, bytes: images.reduce((sum, img) => sum + img.src.length, 0), heights: [...new Set([...document.querySelectorAll('.film-art')].map((b) => b.getBoundingClientRect().height))], page: document.documentElement.scrollHeight };
  });
  const first = await state();
  console.log(`30 rows: ${first.drawn} pictures, ${first.bytes} bytes on the first screen`);
  expect(first.drawn).toBeLessThan(10);
  expect(first.bytes).toBeLessThanOrEqual(400_000);
  expect(first.heights).toEqual([207]);
  await box(page).last().scrollIntoViewIfNeeded();
  await expect(box(page).last().locator('img')).toHaveCount(1);
  expect(await state()).toMatchObject({ heights: [207], page: first.page });
});

test('the box has the colours of the film before the picture, a hidden box draws nothing, and only the open film has grain', async ({ page }) => {
  await openArt(page);
  await page.addStyleTag({ content: 'main { display: none }' });
  await page.evaluate((f) => window.art.show(f, 'full', 347), films(1));
  await expect(box(page)).toHaveCount(1);
  expect(await box(page).evaluate((e) => getComputedStyle(e).backgroundImage)).toMatch(/^linear-gradient\(/);
  await expect(box(page).locator('img')).toHaveCount(0);
  await page.addStyleTag({ content: 'main { display: block !important }' });
  await expect(box(page).locator('img')).toHaveCount(1);
  const grain = () => box(page).evaluate((e) => getComputedStyle(e, '::after').backgroundImage);
  expect(await grain()).toContain('/scenes/grain.png');
  await page.evaluate((f) => window.art.show(f, 'thumb', 53), films(1));
  await expect.poll(grain).toBe('none');
});
