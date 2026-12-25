import { expect, test, type Locator, type Page } from '@playwright/test';
import { fixtureImages } from '../src/db/fixture-images.ts';
import { t } from '../src/i18n/index.ts';
import { CONSUMER_ROUTES, fillProfile, openRoute } from './consumer-routes.ts';
import { faint } from './contrast.ts';
import { askMood, showPick } from './pick-helpers.ts';
import { openTaste } from './taste.ts';
import { inTheme } from './theme.ts';

/** The server with film images on. Every image is drawn here: no test meets a real one. */
const IMAGES = '**/api/v1/film-images/**';
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1440, height: 900 };
const LONG_TITLE = 'The Lord of the Rings: The Fellowship of the Ring';

const svg = (inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">${inside}</svg>`;
const PICTURES = {
  white: svg('<rect width="1280" height="720" fill="#fff"/>'),
  black: svg('<rect width="1280" height="720"/>'),
  checker: svg('<pattern id="p" width="12" height="12" patternUnits="userSpaceOnUse"><path fill="#fff" d="M0 0h12v12H0z"/><path d="M0 0h6v6H0zM6 6h6v6H6z"/></pattern><rect width="1280" height="720" fill="url(#p)"/>'),
  face: svg('<rect width="1280" height="720" fill="#7d9bb0"/><path d="M0 560 420 380l420 160 440-190v370H0z" fill="#46604f"/><path d="M470 720q20-170 210-170t210 170z" fill="#8c3f35"/><ellipse cx="680" cy="330" rx="130" ry="170" fill="#d9a583"/><circle cx="635" cy="305" r="13"/><circle cx="725" cy="305" r="13"/><path d="M630 410q50 40 100 0" fill="none" stroke="#5b2a22" stroke-width="10"/>'),
};
type Picture = keyof typeof PICTURES;

/** Answers every image request, and counts them. */
async function images(page: Page, { picture = 'face' as Picture, after = 0, status = 200 } = {}) {
  const now = { picture, asked: [] as string[] };
  await page.route(IMAGES, async (route) => {
    now.asked.push(route.request().url());
    if (after) await new Promise((done) => setTimeout(done, after));
    await route.fulfill(status === 200 ? { contentType: 'image/svg+xml', headers: { 'cache-control': 'no-store' }, body: PICTURES[now.picture] } : { status });
  });
  return now;
}

/** Gives every pick a backdrop and the first one a long title. */
async function pictured(page: Page) {
  await page.route('**/api/v1/recommend', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const { film } of body.items) film.images = { backdrop: '0123456789ab' };
    body.items[0].film.title = LONG_TITLE;
    await route.fulfill({ response, json: body });
  });
}

const photo = (place: Locator) => place.locator('.film-photo[data-shown]');
const scene = (place: Locator) => place.locator('.film-art > img:not(.film-photo)');
/** The first row with an image. */
const picturedRow = (page: Page) => page.locator('.scene-row:has(.film-photo)').first();
const settled = (page: Page) => page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));

const save = async (page: Page, ids: string[]) => {
  for (const filmId of ids) expect((await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'watchlist' } })).ok()).toBe(true);
};
/** Arrival and three others: each kind of film is there. */
const SAVED = ['Q20382729', 'Q190908', 'Q39571', 'Q196602'];

/** The layout shifts of the page so far that moved something inside these elements. */
const shiftInside = (page: Page, selector: string) =>
  page.evaluate(async (selector) => {
    type Shift = PerformanceEntry & { value: number; sources?: Array<{ node?: Node | null }> };
    const entries: Shift[] = [];
    const observer = new PerformanceObserver((list) => entries.push(...(list.getEntries() as Shift[])));
    observer.observe({ type: 'layout-shift', buffered: true });
    await new Promise((r) => setTimeout(r, 100));
    observer.disconnect();
    const parts = [...document.querySelectorAll(selector)];
    return entries.filter((e) => e.sources?.some((s) => s.node && parts.some((p) => p.contains(s.node!)))).reduce((sum, e) => sum + e.value, 0);
  }, selector);

test('the open film shows its backdrop, and its scene when it has none', async ({ page }) => {
  await images(page);
  const answer = page.waitForResponse('**/api/v1/recommend');
  await askMood(page);
  const { items } = (await (await answer).json()) as { items: Array<{ film: { id: string } }> };
  const kinds = items.map(({ film }) => fixtureImages(film.id).backdrop);
  expect(new Set(kinds).size, 'both kinds of film are picked').toBe(2);
  for (const [i, backdrop] of kinds.entries()) {
    const place = (await showPick(page, i)).locator('.card-scene');
    await expect(backdrop ? photo(place) : scene(place)).toBeVisible();
    await expect(backdrop ? scene(place) : place.locator('.film-photo')).toHaveCount(0);
    if (backdrop) await expect(photo(place)).toHaveAttribute('alt', '');
  }
});

test('the credit stands once on each page with film pictures, under the first screen, and on no other', async ({ page }) => {
  await images(page);
  await fillProfile(page);
  const credit = page.getByTestId('film-credit');
  for (const route of CONSUMER_ROUTES) {
    await openRoute(page, route);
    const bare = ['/stats', '/you', '/you/data', '/about', '/no-such-page'].includes(route[0]);
    await expect(credit, route[0]).toHaveCount(bare ? 0 : 1);
    if (bare) continue;
    await expect(credit).toContainText('This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.');
    expect((await credit.boundingBox())!.y, route[0]).toBeGreaterThanOrEqual(page.viewportSize()!.height);
  }
  await page.goto('/list');
  await expect(credit.getByRole('img', { name: 'TMDB' })).not.toHaveJSProperty('naturalWidth', 0);
  await credit.scrollIntoViewIfNeeded();
  const link = credit.getByRole('link', { name: t.images.credit });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await expect(page).toHaveURL('/about');
  await expect(page.getByText(t.about.tmdbImages)).toBeVisible();
});

test('a phone starts six images before the first act, and the others after it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 4000 });
  await fillProfile(page);
  await page.route('**/api/v1/profile/lists', async (route) => {
    const response = await route.fetch();
    const lists = await response.json();
    const [first] = lists.watchlist;
    lists.watchlist = Array.from({ length: 9 }, (_, i) => ({ ...first, film: { ...first.film, id: `Q${i + 1}`, title: `Film ${i + 1}`, images: { backdrop: '0123456789ab' } } }));
    await route.fulfill({ response, json: lists });
  });
  const { asked } = await images(page);
  await page.goto('/list');
  const rows = page.getByTestId('list-film');
  await expect(rows).toHaveCount(9);
  await expect(photo(page.locator('body'))).toHaveCount(6);
  await expect(scene(rows)).toHaveCount(3);
  expect(asked).toHaveLength(6);
  await page.keyboard.press('Shift');
  await expect(photo(page.locator('body'))).toHaveCount(9);
  await expect(scene(rows)).toHaveCount(0);
  expect(new Set(asked).size).toBe(9);
  expect(asked).toHaveLength(9);
});

for (const [name, answer] of [['at once', {}], ['after 3 s', { after: 3000 }], ['with 404', { status: 404 }]] as const) {
  test(`nothing moves and no box is empty when an image answers ${name}`, async ({ page }) => {
    const { asked } = await images(page, answer);
    await pictured(page);
    await openTaste(page);
    const row = picturedRow(page);
    const settledIn = async (place: Locator) => {
      if (name !== 'at once') {
        await expect(scene(place)).toBeVisible();
        await expect(photo(place)).toHaveCount(0);
      }
      if (name === 'with 404') await expect(place.locator('.film-photo')).toHaveCount(0);
      else {
        await expect(photo(place)).toBeVisible();
        await expect(scene(place)).toHaveCount(0);
      }
    };
    if (name === 'with 404') await expect.poll(() => asked.length).toBeGreaterThan(0);
    await settledIn(name === 'with 404' ? page.locator('.scene-row').first() : row);
    expect(await shiftInside(page, '.taste-rows')).toBe(0);
    await askMood(page);
    await settledIn(page.locator('.card-scene').filter({ visible: true }));
    expect(await shiftInside(page, '.card-scene')).toBe(0);
    if (name === 'with 404') expect(new Set(asked).size, 'no second try').toBe(asked.length);
  });
}

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of [PHONE, LAPTOP]) {
    test.describe(`${theme}, ${viewport.width} px`, () => {
      inTheme(theme);
      test.use({ viewport, deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

      test('every word over an image has a contrast of 4.5:1 on the pixels behind it', async ({ page }) => {
        test.setTimeout(120_000);
        const now = await images(page);
        await pictured(page);
        await openTaste(page);
        await save(page, SAVED);
        for (const picture of ['white', 'black', 'checker'] as const) {
          now.picture = picture;
          await askMood(page);
          for (const n of [0, 1]) {
            await expect(photo(await showPick(page, n))).toBeVisible();
            await settled(page);
            expect.soft(await faint(page), `the open film ${n + 1}, ${picture}`).toEqual([]);
          }
          for (const path of ['/onboarding', '/list']) {
            await page.goto(path);
            const row = picturedRow(page);
            await expect(photo(row)).toHaveCount(1);
            await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await settled(page);
            expect.soft(await faint(page, '.scene-row:has(.film-photo)'), `a row of ${path}, ${picture}`).toEqual([]);
          }
        }
      });

      test('the open film with an image', async ({ page }) => {
        await images(page);
        await pictured(page);
        await askMood(page);
        const card = await showPick(page, 1);
        await expect(photo(card)).toBeVisible();
        await settled(page);
        const [box, place] = [(await photo(card).boundingBox())!, (await card.locator('.card-scene').boundingBox())!];
        expect(box.x + box.width).toBeCloseTo(place.x + place.width, 0);
        expect(box.height).toBeCloseTo(place.height, 0);
        await page.screenshot({ path: test.info().outputPath(`open-film-${theme}-${viewport.width}.png`) });
      });
    });
  }
}

test('without a token no page asks for an image or shows the credit', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const plain = new URL(baseURL!);
  plain.port = String(Number(plain.port) - 1);
  const page = await browser.newPage({ baseURL: plain.origin });
  const { asked } = await images(page);
  const logos: string[] = [];
  page.on('request', (r) => r.url().includes('tmdb-logo') && logos.push(r.url()));
  await fillProfile(page);
  for (const route of CONSUMER_ROUTES) {
    await openRoute(page, route);
    await expect(page.getByTestId('film-credit')).toHaveCount(0);
    await expect(page.locator('.film-photo, .credited-page')).toHaveCount(0);
  }
  await askMood(page);
  await expect(scene(page.locator('.card-scene').filter({ visible: true }))).toBeVisible();
  expect([...asked, ...logos]).toEqual([]);
  await page.close();
});
