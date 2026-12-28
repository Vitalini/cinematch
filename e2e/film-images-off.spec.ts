import { expect, test, type Page } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { filmImageAddress } from '../src/data/tmdb/image-address.ts';
import { CONSUMER_ROUTES, fillProfile, openRoute } from './consumer-routes.ts';
import { askMood } from './pick-helpers.ts';

/**
 * Two servers with one build and one catalogue: the first has no token, the second has a token, stored
 * TMDB rows and this switch at `off`. `scripts/e2e.sh` runs this file once for each switch.
 */
const SWITCH = process.env.E2E_SWITCHED_OFF!;
/** `TMDB_DISPLAY=off` hides the rating too; `FILM_IMAGES=off` leaves it and the services, each with its own credit. */
const RATED = SWITCH === 'FILM_IMAGES';
const STAYS = '[data-testid="tmdb-credit"], [data-testid="where-to-watch"]';

/** High enough for each list to draw all its pictures, and with no motion to wait for. */
test.use({ viewport: { width: 390, height: 5000 }, deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

/**
 * The words and the elements of the page, once every picture of it is drawn. The TMDB rating line and the services
 * are left out when they may show. Then the page is painted anew: a line on half a pixel keeps the shade that it got
 * while the page arrived, so without this two pages of one server differ in a few pixels.
 */
async function pageOf(page: Page) {
  if (RATED) await page.addStyleTag({ content: `:is(${STAYS}) { display: none !important; }` });
  await page.waitForLoadState('networkidle');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.film-art')].filter((el) => el.checkVisibility() && !el.querySelector('img')).length)).toBe(0);
  return page.evaluate(async (leftOut) => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter((img) => img.checkVisibility()).map((img) => img.decode().catch(() => {})));
    (document.activeElement as HTMLElement | null)?.blur();
    const words = document.body.innerText;
    const copy = document.body.cloneNode(true) as HTMLElement;
    for (const el of copy.querySelectorAll(`script, style, ${leftOut}`)) el.remove();
    for (const display of ['none', '']) {
      document.documentElement.style.display = display;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    return { words, elements: copy.innerHTML.replace(/<!--.*?-->/g, '').replaceAll('><', '>\n<') };
  }, RATED ? STAYS : 'template');
}

/** Where two screenshots differ, or null: every pixel counts, with any step. */
const apart = (page: Page, one: Buffer, other: Buffer) =>
  page.evaluate(async (shots) => {
    const [a, b] = await Promise.all(shots.map(async (shot) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const g = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
      g.drawImage(image, 0, 0);
      return g.getImageData(0, 0, image.width, image.height);
    }));
    if (a!.width !== b!.width || a!.height !== b!.height) return 'another size';
    let [pixels, top, bottom] = [0, Infinity, 0];
    for (let at = 0; at < a!.data.length; at += 4) {
      if ([0, 1, 2].every((i) => a!.data[at + i] === b!.data[at + i])) continue;
      const y = Math.floor(at / 4 / a!.width);
      [pixels, top, bottom] = [pixels + 1, Math.min(top, y), Math.max(bottom, y)];
    }
    return pixels ? `${pixels} pixels between y ${top} and ${bottom}` : null;
  }, [one.toString('base64'), other.toString('base64')]);

test(`with ${SWITCH}=off beside a token every screen is the one without a token`, async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const withToken = new URL(baseURL!);
  withToken.port = String(Number(withToken.port) + 1);
  const [plain, off] = [await browser.newPage({ baseURL }), await browser.newPage({ baseURL: withToken.origin })];
  const asked: string[] = [];
  const answers: string[] = [];
  off.on('request', (r) => {
    if (/film-images/.test(r.url()) || (!RATED && /tmdb/.test(r.url()))) asked.push(r.url());
    if (new URL(r.url()).protocol.startsWith('http') && new URL(r.url()).host !== withToken.host) asked.push(r.url());
  });
  off.on('response', async (r) => {
    if (r.url().includes('/api/v1/') && r.request().method() !== 'OPTIONS') answers.push(await r.text().catch(() => ''));
  });
  const both = <T>(run: (page: Page) => Promise<T>) => Promise.all([plain, off].map(run));
  const same = async (what: string) => {
    const [a, b] = await both(pageOf);
    expect.soft(b!.words, what).toBe(a!.words);
    expect.soft(b!.elements, `${what}: the same elements`).toBe(a!.elements);
    const [one, other] = await both((page) => page.screenshot({ animations: 'disabled' }));
    expect.soft(await apart(plain, one!, other!), `${what}: the same pixels`).toBeNull();
    await expect.soft(off.locator('.film-photo, .credited-page, .detail-poster, [data-testid="film-credit"]'), what).toHaveCount(0);
  };

  await both(fillProfile);
  for (const route of CONSUMER_ROUTES) {
    await both((page) => openRoute(page, route));
    // About names TMDB while the rating may show.
    if (RATED && route[0] === '/about') {
      await expect(off.getByText(t.about.tmdb)).toBeVisible();
      await expect(off.getByText(t.about.tmdbImages)).toHaveCount(0);
    } else await same(route[0]);
  }
  await both((page) => askMood(page));
  await expect(off.getByTestId('tmdb-credit').filter({ visible: true })).toHaveCount(RATED ? 1 : 0);
  // The logo file is there in these runs, so the credit has its picture.
  if (RATED) await expect.poll(() => off.locator('.tmdb-logo-small').filter({ visible: true }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await same('the picks of a mood');

  expect(asked).toEqual([]);
  expect(answers.length).toBeGreaterThan(10);
  expect(answers.filter((a) => a.includes('"images"') || (!RATED && /"(?:tmdb|watch)"/.test(a)))).toEqual([]);
  // A stored row has an image, and the server still does not hand it out.
  expect((await off.request.get(filmImageAddress('Q190908', 'backdrop', 'w780', '0123456789ab'))).status()).toBe(404);
  await both((page) => page.close());
});
