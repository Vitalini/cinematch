import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { t } from '../src/i18n/index.ts';
import { iconSvg } from '../scripts/icons.ts';
import { fillProfile } from './consumer-routes.ts';
import { askMood, pickCards } from './pick-helpers.ts';
import { openTaste, ratingOf } from './taste.ts';

/**
 * The pictures of the README and the guide, and the social preview: `npm run shots -- readme`. They replace
 * the files in `.github/assets`. They show the fixture catalogue on the server without a token, on a fixed
 * day, so they hold drawn scenes only.
 */
const TODAY = process.env.CINEMATCH_TODAY!;
const VIEWS = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  laptop: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
};
type Theme = 'dark' | 'light';

/** What the picture holds: the whole width or the width of `column`, from the top of the page or `from`, to the end of the screen or `to`. */
interface Crop {
  from?: Locator;
  to?: Locator;
  column?: Locator;
  /** The room over `from` and under `to`, where something stands close to them. */
  above?: number;
  below?: number;
}
interface Shot {
  /** One file for each theme: `<name>-<theme>.webp`. */
  name: string;
  themes: readonly Theme[];
  view: keyof typeof VIEWS;
  /** The width of the file, with the gutter. */
  width: number;
  maxKiB: number;
  /** Brings a new visitor to the screen. */
  open(page: Page): Promise<Crop | void>;
}

/** Room around the elements that a picture starts and ends with, in CSS pixels. */
const PAD = 12;
/** The card: its transparent gutter and its corners, in CSS pixels. */
const GUTTER = 16;
const RADIUS = 14;
const SCALE = 2;

/** The demo profile with the Cozy picks. The caption of the README names the film, its reason and the four others. */
async function openCozy(page: Page) {
  await fillProfile(page);
  await askMood(page, 'Cozy');
  const first = pickCards(page).first();
  await expect(first).toContainText('Amélie');
  await expect(first.getByTestId('film-why')).toContainText('Light and gentle, as you asked.');
  await expect(pickCards(page)).toHaveCount(5);
  return first;
}

/** Stats of the demo profile. The caption of the guide names the numbers. */
async function openStats(page: Page) {
  await fillProfile(page);
  await page.goto('/stats');
  await expect(page.getByTestId('stat-films')).toContainText('5');
  await expect(page.getByTestId('stat-time')).toContainText('9 h 33 min');
  const ratings = page.getByTestId('stats-film-ratings');
  await expect(ratings).toContainText(/2 · 40%.*2 · 40%.*1 · 20%/s);
  return { from: page.getByRole('heading', { level: 1 }), to: ratings, above: 8 };
}

const SHOTS: readonly Shot[] = [
  {
    name: 'hero',
    themes: ['dark', 'light'],
    view: 'laptop',
    width: 1600,
    maxKiB: 125,
    // As far as the last row, a line of the text on the left would be cut.
    open: async (page) => ({ to: (await openCozy(page)).locator('.card-excerpt'), below: 6 }),
  },
  {
    name: 'hero-phone',
    themes: ['dark', 'light'],
    view: 'phone',
    width: 720,
    maxKiB: 70,
    open: async (page) => {
      await openCozy(page);
      // The next button stands close under the row.
      return { to: page.getByTestId('pick-thumbs'), below: 6 };
    },
  },
  {
    name: 'limits',
    themes: ['dark', 'light'],
    view: 'phone',
    width: 720,
    maxKiB: 70,
    open: async (page) => {
      await page.goto('/');
      await page.getByLabel(t.tonight.textLabel).fill('a film under 90 minutes, no romance');
      await page.getByRole('button', { name: t.tonight.textSubmit, exact: true }).click();
      await expect(page.getByTestId('understood-runtime')).toContainText('89', { timeout: 30_000 });
      await expect(page.getByTestId('understood-left-out')).toContainText(t.themes.romance.label);
      await expect(page.getByTestId('short-set')).toBeVisible();
      // The number that the caption gives.
      await expect(pickCards(page)).toHaveCount(3);
    },
  },
  {
    name: 'taste',
    themes: ['dark', 'light'],
    view: 'phone',
    width: 720,
    maxKiB: 70,
    open: async (page) => {
      const rows = await openTaste(page);
      for (const [n, level] of [t.rating.loved, t.rating.ok].entries()) {
        // The first rating of a new visitor makes the profile, so its first request may fail.
        const saved = page.waitForResponse((r) => r.url().includes('/reactions') && r.request().method() === 'POST' && r.ok());
        const choice = ratingOf(rows.nth(n), level);
        await choice.click();
        await saved;
        await expect(choice).toHaveAttribute('aria-checked', 'true');
      }
      await expect(page.getByTestId('inline-message')).toHaveCount(0);
    },
  },
  {
    name: 'discovery',
    themes: ['dark'],
    view: 'phone',
    width: 720,
    maxKiB: 70,
    open: async (page) => {
      await page.goto('/');
      await page.getByLabel(t.tonight.textLabel).fill('a quiet drama from Japan');
      await page.getByTestId('filters-toggle').click();
      for (const name of [t.company.couple, t.runtime.upTo(120), t.familiarity.less]) await page.getByRole('radio', { name, exact: true }).check();
      const panel = page.getByTestId('filters-panel');
      return { from: panel.getByText(t.company.legend, { exact: true }), to: panel.getByTestId('limits-done') };
    },
  },
  {
    name: 'at-home',
    themes: ['light'],
    view: 'phone',
    width: 720,
    maxKiB: 70,
    open: async (page) => {
      await page.goto('/new-releases');
      await page.getByRole('checkbox', { name: t.releases.homeOnly }).check();
      await expect(page.getByRole('checkbox', { name: t.releases.cinemaOnly })).not.toBeChecked();
      await expect(page.getByTestId('releases-unstated')).toBeVisible();
      const second = page.getByTestId('release-row').nth(1);
      await expect(second).toContainText('Salt Road Sonata');
      return { to: second };
    },
  },
  {
    name: 'stats',
    themes: ['dark'],
    view: 'laptop',
    width: 1280,
    maxKiB: 75,
    open: async (page) => ({ ...(await openStats(page)), column: page.getByTestId('stats') }),
  },
  {
    name: 'stats-phone',
    themes: ['dark'],
    view: 'phone',
    width: 720,
    maxKiB: 70,
    open: openStats,
  },
];

const asset = (file: string) => fileURLToPath(new URL(`../.github/assets/${file}`, import.meta.url));

/** Waits for the font, two frames, and every picture near the screen. */
const settle = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await Promise.all([...document.images].map((image) => image.decode()));
  });

async function cropBox(page: Page, { from, to, column, above = PAD, below = PAD }: Crop) {
  const box = async (part: Locator) => (await part.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  const top = from ? Math.floor((await box(from)).y) - above : 0;
  const end = to && (await box(to));
  const bottom = end ? Math.ceil(end.y + end.height) + below : height;
  const sides = column && (await box(column));
  const left = sides ? Math.floor(sides.x) - PAD : 0;
  return { x: left, y: top, width: sides ? Math.ceil(sides.width) + 2 * PAD : width, height: bottom - top };
}
type Box = Awaited<ReturnType<typeof cropBox>>;

/** The controls that the edge of the picture, or the dock of a phone, cuts. */
const cutControls = (page: Page, crop: Box) =>
  page.evaluate(({ x, y, width, height }) => {
    const nav = document.querySelector('.site-nav')!;
    const dock = getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : Infinity;
    return [...document.querySelectorAll('a, button, input, select, label, [role=radio], .chip')]
      .filter((el) => {
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
        const r = el.getBoundingClientRect();
        const end = nav.contains(el) ? y + height : Math.min(y + height, dock);
        const apart = r.right <= x || r.left >= x + width || r.bottom <= y || r.top >= end;
        return !apart && (r.left < x || r.right > x + width || r.top < y || r.bottom > end);
      })
      .map((el) => el.getAttribute('aria-label') ?? el.textContent);
  }, crop);

/** A rounded card on a soft shadow, with clear space around it. */
async function asCard(shot: Buffer, { width, height }: Box, fileWidth: number) {
  const px = (n: number) => n * SCALE;
  const size = { width: px(width), height: px(height) };
  const rect = (attributes: string) => `<rect width="${size.width}" height="${size.height}" rx="${px(RADIUS)}" ${attributes}/>`;
  const svg = (w: number, h: number, content: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${content}</svg>`);
  const full = [size.width + px(2 * GUTTER), size.height + px(2 * GUTTER)] as const;
  const shadow = svg(...full, `<filter id="soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${px(2.5)}"/></filter><g transform="translate(${px(GUTTER)} ${px(GUTTER + 3)})">${rect('fill="#000" fill-opacity=".12" filter="url(#soft)"')}</g>`);
  const card = await sharp(shot).composite([{ input: svg(size.width, size.height, rect('')), blend: 'dest-in' }]).png().toBuffer();
  // Two steps: Sharp resizes before it composes.
  const whole = await sharp(shadow).composite([{ input: card, left: px(GUTTER), top: px(GUTTER) }]).png().toBuffer();
  return sharp(whole).resize({ width: fileWidth }).webp({ quality: 82, effort: 6 }).toBuffer();
}

/** Lets the page reach its own server only, and returns the addresses it asked for elsewhere. */
async function keepLocal(page: Page, baseURL: string) {
  const outside: string[] = [];
  await page.context().route(
    (url) => /^(https?|wss?):$/.test(url.protocol) && url.origin !== baseURL,
    (route) => {
      outside.push(route.request().url());
      return route.abort();
    },
  );
  return outside;
}

/** The app was started without film images, and every picture on the page is one that it draws or ships. */
async function expectOwnPictures(page: Page) {
  const addresses = await page.evaluate(() => [...document.images].map((image) => image.currentSrc.slice(0, 200)));
  for (const address of addresses) expect(address).toMatch(/^(data:image\/svg|blob:|http:\/\/127\.0\.0\.1:\d+\/scenes\/)/);
  await expect(page.locator('.film-photo, [data-testid="film-credit"], [data-testid="tmdb-credit"], [data-testid="watch-credit"]')).toHaveCount(0);
}

test.use({ serviceWorkers: 'block' });

for (const { name, themes, view, width, maxKiB, open } of SHOTS) {
  for (const theme of themes) {
    const file = `${name}-${theme}.webp`;
    test.describe(file, () => {
      test.use({ ...VIEWS[view], deviceScaleFactor: SCALE, colorScheme: theme, contextOptions: { reducedMotion: 'reduce' } });
      test('is drawn again', async ({ page, baseURL }) => {
        const outside = await keepLocal(page, baseURL!);
        await page.clock.setFixedTime(`${TODAY}T12:00:00Z`);
        await page.addInitScript((choice) => localStorage.setItem('cinematch.theme', choice), theme);
        const crop = (await open(page)) ?? {};
        await page.evaluate(() => {
          (document.activeElement as HTMLElement | null)?.blur();
          scrollTo(0, 0);
        });
        await settle(page);
        let box = await cropBox(page, crop);
        const { width: pageWidth, height } = page.viewportSize()!;
        // A picture that ends further down needs a taller screen: on a phone the dock would lie over its end.
        const end = box.y + box.height + (view === 'phone' ? 100 : 0);
        if (crop.to && end > height) {
          await page.setViewportSize({ width: pageWidth, height: end });
          await settle(page);
          box = await cropBox(page, crop);
        }
        expect(box.y + box.height, 'the picture ends on the screen').toBeLessThanOrEqual(page.viewportSize()!.height);
        expect.soft(await cutControls(page, box), 'cut controls').toEqual([]);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expectOwnPictures(page);
        const picture = await asCard(await page.screenshot({ clip: box }), box, width);
        await sharp(picture).toFile(asset(file));
        expect.soft(picture.length / 1024, 'KiB').toBeLessThanOrEqual(maxKiB);
        expect(outside, 'requests to other hosts').toEqual([]);
      });
    });
  }
}

test.describe('social-preview.png', () => {
  test.use({ viewport: { width: 1280, height: 640 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1, colorScheme: 'dark' });
  test('is drawn again', async ({ page, baseURL }) => {
    const outside = await keepLocal(page, baseURL!);
    await page.goto('/about');
    await page.evaluate(
      ([mark, name]) => {
        document.body.innerHTML = `
          <div style="position:fixed;inset:0;z-index:99;background:#0e0e15;color:#fff;letter-spacing:-.03em">
            <div style="position:absolute;inset:0 0 0 40%;background:linear-gradient(90deg,#0e0e15,transparent 46%),url(/scenes/theatre-2400.webp) 50% 30%/cover"></div>
            <div style="position:absolute;left:88px;top:174px;display:flex;align-items:center;gap:20px;font-size:84px;line-height:1;font-weight:700">
              <img src="${mark}" alt="" width="84" height="84" style="margin-left:-9px;border-radius:22px">${name}
            </div>
            <p id="lines" style="position:absolute;left:88px;top:322px;margin:0;font-size:40px;line-height:52px;font-weight:500;white-space:nowrap">Film picks for tonight.<br>Ranked on your machine.</p>
          </div>`;
      },
      [`data:image/svg+xml,${encodeURIComponent(iconSvg(1))}`, t.app.name] as const,
    );
    await settle(page);
    await page.waitForLoadState('networkidle');
    expect((await page.locator('#lines').boundingBox())!.width + 88).toBeLessThanOrEqual(0.52 * 1280);
    const picture = await sharp(await page.screenshot()).removeAlpha().png({ palette: true, quality: 95, effort: 10 }).toBuffer();
    await sharp(picture).toFile(asset('social-preview.png'));
    expect(picture.length / 1024, 'KiB').toBeLessThan(500);
    expect(outside, 'requests to other hosts').toEqual([]);
  });
});
