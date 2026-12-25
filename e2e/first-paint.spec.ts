import { t } from '../src/i18n/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { THEME_SCRIPT } from '../src/app/theme.ts';
import { settled, shiftInside } from './paint.ts';
import { openDetail } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openTaste } from './taste.ts';
import { openIn } from './theme.ts';

/** The sum of layout shifts inside Tonight's title and the visitor's line from navigation start until the profile answered. */
async function heroShift(page: Page): Promise<number> {
  const profile = page.waitForResponse((r) => r.url().endsWith('/api/v1/profile'));
  await page.goto('/');
  await profile;
  // One more frame, so a shift caused by the answer is recorded.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return shiftInside(page, '.hero, .ask-notes');
}

/** Waits until the pictures in view and the font are there, and one more frame. */
async function rowsPainted(page: Page, rows: string) {
  await expect.poll(() => page.locator(`${rows} img`).first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await settled(page);
}

test('the first-visit banner is in the first paint and nothing below it moves', async ({ page }) => {
  expect(await heroShift(page)).toBe(0);
  await expect(page.getByTestId('first-run')).toBeVisible();
});

test('the "tuned by" line is in the first paint for a visitor with a profile', async ({ page }) => {
  await startProfile(page);
  for (const filmId of ['Q190525', 'Q20382729']) await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'love' } });
  // The first load after the marks stores the new summary; the next one paints from it.
  await heroShift(page);
  expect(await heroShift(page)).toBe(0);
  await expect(page.getByText(/^Tuned by 2 films/)).toBeVisible();
  await expect(page.getByTestId('first-run')).toBeHidden();
});

for (const width of [390, 1440]) {
  test(`the rows of Taste and My list stay still while their pictures load at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openTaste(page);
    await page.reload();
    await rowsPainted(page, '.taste-rows');
    expect(await shiftInside(page, '.taste-rows')).toBe(0);
    await startProfile(page);
    for (const filmId of ['Q190525', 'Q20382729']) expect((await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'watchlist' } })).ok()).toBe(true);
    await page.goto('/list');
    await rowsPainted(page, '.film-rows-scenes');
    expect(await shiftInside(page, '.film-rows-scenes')).toBe(0);
    // The check sees a row that moves.
    await page.locator('.film-rows-scenes').evaluate((el) => { el.style.marginTop = '40px'; });
    await expect.poll(() => shiftInside(page, '.film-rows-scenes')).toBeGreaterThan(0);
  });
}

/** Opens a page with the profile answer held back, reads it, lets the answer in, waits for `ready` and reads again. */
async function aroundTheProfile<T>(page: Page, path: string, read: () => Promise<T>, ready: () => Promise<void>): Promise<[T, T]> {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/v1/profile', async (route) => { await held; await route.continue(); });
  try {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await settled(page);
    const before = await read();
    release();
    await ready();
    await settled(page);
    return [before, await read()];
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
}
const top = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!.y;

for (const width of [390, 1440]) {
  test(`the numbers of Stats take the place of their skeleton at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await startProfile(page);
    for (const filmId of ['Q190525', 'Q20382729']) expect((await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'love' } })).ok()).toBe(true);
    const [before, after] = await aroundTheProfile(page, '/stats', () => top(page, '.stat-tiles'), () => expect(page.getByTestId('stats')).toBeVisible());
    expect(Math.abs(after - before), `${before} and ${after}`).toBeLessThanOrEqual(1);
    expect(await shiftInside(page, 'main')).toBe(0);
    // The check sees numbers that move.
    await page.locator('.stat-tiles').evaluate((el) => { el.style.marginTop = '40px'; });
    await expect.poll(() => shiftInside(page, 'main')).toBeGreaterThan(0);
  });

  for (const [answer, company] of [['alone', 'solo'], ['partner', 'couple'], ['kids', 'kids']] as const) {
    test(`"Change limits" stays when the company "${company}" comes at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await startProfile(page);
      expect((await page.request.patch('/api/v1/profile', { data: { about: { watchWith: [answer], lovedGenres: [], neverGenres: [], eras: [], intensity: null } } })).ok()).toBe(true);
      const left = async () => (await page.getByTestId('filters-toggle').boundingBox())!.x;
      const [before, after] = await aroundTheProfile(page, '/', left, () => expect(page.getByTestId('limits-line')).toHaveText(`${t.company[company]} · ${t.runtime.any}`));
      expect(after).toBe(before);
      expect(await shiftInside(page, '.ask')).toBe(0);
      // The check sees a button that moves.
      await page.locator('.limits-text').evaluate((el) => { el.style.marginLeft = '40px'; });
      await expect.poll(() => shiftInside(page, '.ask')).toBeGreaterThan(0);
    });
  }
}

for (const width of [320, 1440]) {
  test(`the order of New releases stays when the profile answers at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await startProfile(page);
    const box = async () => (await page.locator('.release-tools > .lists-order').boundingBox())!;
    const order = page.getByRole('combobox', { name: t.releases.orderLabel });
    const [line, sameLine] = await aroundTheProfile(page, '/new-releases', box, () => expect(page.getByTestId('release-list')).toHaveAttribute('aria-busy', 'false'));
    expect(sameLine).toEqual(line);
    await expect(order).toBeHidden();
    expect((await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190525', kind: 'love' } })).ok()).toBe(true);
    // One visit lets the browser remember that there is a taste.
    await page.goto('/new-releases');
    await expect(order).toBeVisible();
    const [choice, sameChoice] = await aroundTheProfile(page, '/new-releases', box, () => expect(page.getByTestId('release-list')).toHaveAttribute('aria-busy', 'false'));
    expect(sameChoice).toEqual(choice);
    expect(choice.width).not.toBe(line.width);
    await expect(order).toBeVisible();
  });
}

test.describe('on a 1440 px desktop', () => {
  test.use({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false });

  test('the first-visit buttons stay where the first paint put them', async ({ page }) => {
    // The first frame after parsing, before a late font or style could move the buttons.
    await page.addInitScript(() => {
      const w = window as unknown as { firstRun: unknown };
      addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
        w.firstRun = [...document.querySelectorAll('.first-run a, .first-run button')].map((el) => el.getBoundingClientRect().toJSON());
      }));
    });
    expect(await heroShift(page)).toBe(0);
    await page.evaluate(() => document.fonts.ready);
    const { first, last } = await page.evaluate(() => ({
      first: (window as unknown as { firstRun: unknown }).firstRun,
      last: [...document.querySelectorAll('.first-run a, .first-run button')].map((el) => el.getBoundingClientRect().toJSON()),
    }));
    expect(last).toHaveLength(2);
    expect(last).toEqual(first);
  });
});

test('a rating from a pick prevents a first-run banner flash on the next home load', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  const card = page.getByTestId('film-card').first();
  await expect(card).toBeVisible();
  await openDetail(card);
  await card.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(card.getByTestId('inline-message')).toContainText(t.rating.savedNext);
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      document.documentElement.dataset.firstVisitor = document.documentElement.dataset.visitor;
    });
  });
  // Keep the profile response pending until after the first-paint state is inspected.
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/v1/profile', async (route) => { await held; await route.continue(); });
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-first-visitor', 'none');
    await expect(page.getByTestId('first-run')).toBeHidden();
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
  expect(await heroShift(page)).toBe(0);
  await expect(page.getByTestId('first-run')).toBeHidden();
});

test('the fresh About you step takes the place of the Taste head and the loading skeleton', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/v1/onboarding', async (route) => { await held; await route.continue(); });
  try {
    await page.goto('/onboarding', { waitUntil: 'domcontentloaded' });
    const loading = page.getByRole('status').filter({ hasText: t.onboarding.loading });
    await expect(loading).toBeVisible();
    // The first paint has the Taste head with the skeleton.
    await expect(page.locator('h1')).toHaveText(t.onboarding.title);
    await page.evaluate(() => document.fonts.ready);
    const hero = (await page.locator('.hero').boundingBox())!;
    release();
    const step = page.getByTestId('about-step');
    await expect(step).toHaveAttribute('data-mode', 'first');
    await expect(loading).toHaveCount(0);
    // One head at a time: the About you head starts where the Taste head was.
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText(t.aboutYou.title);
    await expect(page.getByRole('heading', { name: t.onboarding.title, exact: true })).toHaveCount(0);
    await expect(page.locator('.hero')).toHaveCount(1);
    const head = (await step.locator('.hero').boundingBox())!;
    expect([head.x, head.y]).toEqual([hero.x, hero.y]);
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

// The second row serves the page with the theme script after its content: the check must see the wrong theme there.
for (const [place, seen] of [['head', 'light'], ['end of the body', 'dark']] as const) {
  test(`with the theme script in the ${place}, the first element of the page comes in the ${seen} theme`, async ({ page }) => {
    await openIn(page, 'light');
    await page.addInitScript(() => {
      const watch = new MutationObserver(() => {
        if (!document.body?.firstElementChild) return;
        (window as unknown as { firstTheme?: string }).firstTheme = document.documentElement.dataset.theme;
        watch.disconnect();
      });
      watch.observe(document, { childList: true, subtree: true });
    });
    if (seen === 'dark') {
      await page.route((url) => url.pathname === '/', async (route) => {
        const response = await route.fetch();
        const script = `<script>${THEME_SCRIPT}</script>`;
        const [before, after, ...more] = (await response.text()).split(script);
        expect(after, 'the theme script is in the page').toBeDefined();
        expect(more).toEqual([]);
        await route.fulfill({ response, body: (before! + after!).replace('</body>', () => `${script}</body>`) });
      });
    }
    await page.goto('/');
    expect(await page.evaluate(() => (window as unknown as { firstTheme?: string }).firstTheme)).toBe(seen);
  });
}

test('the one font file is small and asked for before the first paint, and text shows without it', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  // The entry of the first paint can come after the font.
  await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
  const { fonts, paint, displays } = await page.evaluate(() => ({
    fonts: (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((r) => /\.woff2?(\?|$)/.test(r.name)).map((r) => ({ start: r.startTime, bytes: r.encodedBodySize })),
    paint: performance.getEntriesByName('first-contentful-paint')[0]!.startTime,
    displays: [...document.styleSheets].flatMap((s) => [...s.cssRules]).flatMap((r) => (r instanceof CSSFontFaceRule && r.style.getPropertyValue('src').includes('.woff') ? [r.style.getPropertyValue('font-display')] : [])),
  }));
  expect(fonts).toHaveLength(1);
  expect(fonts[0]!.bytes).toBeGreaterThan(0);
  expect(fonts[0]!.bytes).toBeLessThanOrEqual(26 * 1024);
  expect(fonts[0]!.start).toBeLessThan(paint);
  expect(new Set(displays)).toEqual(new Set(['swap']));
});
