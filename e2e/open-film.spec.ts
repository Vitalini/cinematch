import { expect, test, type Page } from '@playwright/test';
import { askMood, openDetail, pickCards, pickTitles, showPick } from './pick-helpers.ts';

/** The bounds of the open film on a phone and on a laptop, and its text over the picture. */
const LONG_TITLE = 'The Lord of the Rings: The Fellowship of the Ring';

/** The first pick of every answer gets this title. */
async function firstPickCalled(page: Page, title: string) {
  await page.route('**/api/v1/recommend', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.items[0].film.title = title;
    await route.fulfill({ response, json: body });
  });
}

/** The edges of the open film's parts on an unscrolled page, in CSS pixels. */
async function edges(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  const card = page.getByTestId('film-card').filter({ visible: true });
  await expect(card).toHaveCount(1);
  const box = async (selector: string, root = card) => {
    const b = (await root.locator(selector).boundingBox())!;
    return { top: b.y, bottom: b.y + b.height, left: b.x, right: b.x + b.width };
  };
  return {
    title: await box('.card-name'),
    why: await box('.card-why'),
    add: await box('[data-action="watchlist"]'),
    last: await box('[data-action="not_this"]'),
    thumbs: await box('.pick-thumbs'),
    dock: await box('.site-nav', page.locator('body')),
    lines: await card.locator('.card-name').evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))),
    // Letters may stand outside their tight lines, so only a cut or a word wider than its box counts.
    whole: await card.locator('.card-name').evaluate((el) => {
      const s = getComputedStyle(el);
      return s.overflow === 'visible' && s.webkitLineClamp === 'none' && el.scrollWidth <= el.clientWidth;
    }),
    width: await page.evaluate(() => document.documentElement.scrollWidth),
  };
}

test('on a phone each film shows its title, reason, actions and the other films with no scroll', async ({ page }) => {
  await askMood(page);
  await expect(pickCards(page)).toHaveCount(5);
  for (let i = 0; i < 5; i++) {
    await showPick(page, i);
    const at = `film ${i + 1}`;
    const e = await edges(page);
    expect.soft(e.whole, `${at}: the title is whole`).toBe(true);
    if (e.lines === 1) {
      expect.soft(e.title.top, `${at}: title`).toBeLessThanOrEqual(260);
      expect.soft(e.add.bottom, `${at}: Add to list`).toBeLessThanOrEqual(480);
    }
    expect.soft(e.thumbs.bottom, `${at}: the row of films`).toBeLessThanOrEqual(e.dock.top);
    expect.soft(e.width, `${at}: sideways scroll`).toBeLessThanOrEqual(390);
  }
});

test('the dock is painted over the page of the open film', async ({ page }) => {
  await askMood(page);
  await showPick(page, 1);
  const dock = page.locator('.site-nav');
  // A word near the lower edge: the fade behind the dock is solid there.
  const clip = (await dock.getByText('My list', { exact: true }).boundingBox())!;
  const seen = await page.screenshot({ clip });
  await dock.evaluate((el) => (el.style.visibility = 'hidden'));
  expect((await page.screenshot({ clip })).equals(seen)).toBe(false);
});

test('a title of 49 letters is whole, with "Add to list" above the dock', async ({ page }) => {
  await firstPickCalled(page, LONG_TITLE);
  await askMood(page);
  await expect(pickTitles(page).first()).toHaveText(LONG_TITLE);
  const e = await edges(page);
  expect(e.whole).toBe(true);
  expect(e.add.bottom).toBeLessThanOrEqual(e.dock.top);
  expect(e.width).toBeLessThanOrEqual(390);
});

test.describe('at 320 px', () => {
  test.use({ viewport: { width: 320, height: 740 } });

  test('the title, the reason and "Add to list" stand above the dock', async ({ page }) => {
    await askMood(page);
    for (let i = 0; i < 5; i++) {
      await showPick(page, i);
      const e = await edges(page);
      expect.soft(e.whole, `film ${i + 1}: the title is whole`).toBe(true);
      for (const part of [e.title, e.why, e.add]) expect.soft(part.bottom, `film ${i + 1}`).toBeLessThanOrEqual(e.dock.top);
      expect.soft(e.width, `film ${i + 1}: sideways scroll`).toBeLessThanOrEqual(320);
    }
  });
});

test.describe('at 1440 px', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false });

  test('each film shows its title, reason, actions and the four others with no scroll', async ({ page }) => {
    await askMood(page);
    for (let i = 0; i < 5; i++) {
      await showPick(page, i);
      const e = await edges(page);
      expect.soft(e.whole, `film ${i + 1}: the title is whole`).toBe(true);
      expect.soft(e.title.top, `film ${i + 1}`).toBeGreaterThanOrEqual(0);
      for (const part of [e.title, e.why, e.add, e.last]) expect.soft(part.bottom, `film ${i + 1}`).toBeLessThanOrEqual(900);
      const others = page.locator('.pick-thumb:not([aria-current])').filter({ visible: true });
      await expect(others).toHaveCount(4);
      for (const film of await others.all()) await expect.soft(film).toBeInViewport({ ratio: 1 });
      expect.soft(e.width, `film ${i + 1}: sideways scroll`).toBeLessThanOrEqual(1440);
    }
  });
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`nothing moves when a late answer arrives at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      const w = window as unknown as { shift: number };
      w.shift = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) if (!e.hadRecentInput) w.shift += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    // A shift within half a second of the tap does not count, so the answer comes after that.
    await page.route('**/api/v1/recommend', async (route) => {
      const response = await route.fetch();
      await new Promise((r) => setTimeout(r, 800));
      await route.fulfill({ response });
    });
    await askMood(page);
    await expect.poll(() => page.locator('.card-scene img').first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBe(0);
  });
}

/**
 * The visible words over the picture of the open film whose colour is under 4.5:1 against any pixel
 * behind them, read from a screenshot of the page without its text.
 */
async function faint(page: Page): Promise<string[]> {
  const words = await page.evaluate(() => {
    const scene = [...document.querySelectorAll('.card-scene')].find((el) => el.checkVisibility())!.getBoundingClientRect();
    const found: Array<{ text: string; colour: string; x: number; y: number; right: number; bottom: number }> = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const text = walk.currentNode.textContent!.trim();
      const el = walk.currentNode.parentElement!;
      if (!text || el.closest('.skip-link, script, style') || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // Text for a screen reader only stands in a box of one pixel.
      let box: HTMLElement | null = el;
      while (box && !(box.offsetWidth <= 1 && getComputedStyle(box).overflow === 'hidden')) box = box.parentElement;
      if (box) continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      for (const b of range.getClientRects()) {
        const line = { x: Math.max(b.left, 0), y: Math.max(b.top, 0), right: Math.min(b.right, innerWidth), bottom: Math.min(b.bottom, scene.bottom, innerHeight) };
        if (line.right - line.x >= 1 && line.bottom - line.y >= 1) found.push({ text: text.slice(0, 30), colour: getComputedStyle(el).color, ...line });
      }
    }
    return found;
  });
  expect(words.length).toBeGreaterThan(4);
  const hidden = await page.addStyleTag({ content: '*, ::before, ::after { color: transparent !important; text-shadow: none !important; }' });
  const shot = (await page.screenshot({ scale: 'css' })).toString('base64');
  await hidden.evaluate((el) => (el as Element).remove());
  return page.evaluate(
    async ({ words, shot }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      const light = (c: ArrayLike<number>, at: number) => {
        const [r, gr, b] = [c[at]!, c[at + 1]!, c[at + 2]!].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * gr! + 0.0722 * b!;
      };
      return words.flatMap(({ text, colour, x, y, right, bottom }) => {
        const [left, top] = [Math.floor(x), Math.floor(y)];
        const [width, height] = [Math.ceil(right) - left, Math.ceil(bottom) - top];
        const pixels = () => g.getImageData(left, top, width, height).data;
        g.drawImage(image, 0, 0);
        const under = pixels();
        g.fillStyle = colour;
        g.fillRect(left, top, width, height);
        const ink = pixels();
        let worst = Infinity;
        for (let at = 0; at < under.length; at += 4) {
          const [a, b] = [light(ink, at), light(under, at)];
          worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
        }
        return worst < 4.5 ? [`${worst.toFixed(2)} "${text}" at ${left},${top}`] : [];
      });
    },
    { words, shot },
  );
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    test.describe(`${colorScheme}, ${viewport.width} px`, () => {
      test.use({ colorScheme, viewport, deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

      test('every word over a picture has a contrast of 4.5:1 on the pixels behind it', async ({ page }) => {
        test.slow();
        await askMood(page);
        await page.evaluate(() => document.fonts.ready);
        const paint = (filter: string) => page.evaluate((f) => document.documentElement.style.setProperty('--scene-test', f), filter);
        await page.addStyleTag({ content: '.card-scene img { filter: var(--scene-test, none); }' });
        for (let i = 0; i < 5; i++) {
          await openDetail(await showPick(page, i));
          await page.evaluate(() => scrollTo(0, 0));
          await expect.poll(() => page.locator('.card-scene img').filter({ visible: true }).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
          expect.soft(await faint(page), `film ${i + 1}`).toEqual([]);
        }
        // No picture is lighter than white or darker than black.
        for (const [name, filter] of [['white', 'brightness(0) invert(1)'], ['black', 'brightness(0)']] as const) {
          await paint(filter);
          expect.soft(await faint(page), `a ${name} picture`).toEqual([]);
        }
      });
    });
  }
}
