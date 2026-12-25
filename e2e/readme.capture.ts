import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { t } from '../src/i18n/index.ts';
import { iconSvg } from '../scripts/icons.ts';
import { fillProfile } from './consumer-routes.ts';
import { openRow } from './lists.ts';
import { askMood, pickCards } from './pick-helpers.ts';
import { openTaste, ratingOf } from './taste.ts';

/**
 * The pictures of the README, from the fixture catalogue: `npm run shots -- readme`. They replace the
 * files in `.github/assets`, so each one has a fixed size.
 */
interface Shot {
  file: string;
  /** The size of the file. */
  size: readonly [width: number, height: number];
  /** The width of the page in the picture, in CSS pixels. */
  page: number;
  theme: 'dark' | 'light';
  /** Brings a new visitor to the screen. The picture starts at the element it returns. */
  open(page: Page): Promise<Locator | void>;
}

const HERO = [1600, 1117] as const;
const PHONE = [780, 1688] as const;

const mood = async (page: Page) => {
  await fillProfile(page);
  await askMood(page);
};

const stats = async (page: Page) => {
  await fillProfile(page);
  await page.goto('/stats');
  await expect(page.getByTestId('stats-film-ratings')).toBeVisible();
};

const SHOTS: readonly Shot[] = [
  { file: 'hero-dark.webp', size: HERO, page: 1440, theme: 'dark', open: mood },
  { file: 'hero-light.webp', size: HERO, page: 1440, theme: 'light', open: mood },
  { file: 'picks-phone.webp', size: PHONE, page: 390, theme: 'dark', open: mood },
  {
    file: 'rating-card.webp',
    size: [684, 1722],
    page: 342,
    theme: 'dark',
    open: async (page) => {
      await mood(page);
      const card = pickCards(page).first();
      await card.getByRole('button', { name: t.actions.seen, exact: true }).click();
      await rate(card, t.rating.loved);
    },
  },
  { file: 'phone-dark.webp', size: PHONE, page: 390, theme: 'dark', open: stats },
  {
    file: 'search-dark.webp',
    size: [1600, 1067],
    page: 1440,
    theme: 'dark',
    open: async (page) => {
      await page.goto('/search?q=villeneuve');
      await expect(page.getByTestId('search-film').first()).toBeVisible();
    },
  },
  {
    file: 'series-card.webp',
    size: [1016, 1242],
    page: 508,
    theme: 'dark',
    open: async (page) => {
      await page.goto('/search?q=breaking%20bad');
      const card = page.getByTestId('search-series').filter({ hasText: 'Breaking Bad' });
      await openRow(card);
      await card.getByRole('button', { name: 'Seen in full' }).click();
      await rate(card, t.rating.loved);
      return card;
    },
  },
  {
    file: 'about-phone.webp',
    size: PHONE,
    page: 390,
    theme: 'dark',
    open: async (page) => {
      await page.goto('/onboarding');
      await expect(page.getByTestId('about-step')).toBeVisible();
    },
  },
  {
    file: 'taste-phone.webp',
    size: PHONE,
    page: 390,
    theme: 'light',
    open: async (page) => {
      const rows = await openTaste(page);
      await rate(rows.first(), t.rating.loved);
      await rate(rows.nth(1), t.rating.ok);
    },
  },
  { file: 'stats.webp', size: [1600, 1611], page: 1440, theme: 'dark', open: stats },
];

async function rate(place: Locator, level: string) {
  const choice = ratingOf(place, level);
  await choice.click();
  await expect(choice).toHaveAttribute('aria-checked', 'true');
}

/** The name and the line of the app on the page colour, beside the theatre. */
const banner = (height: number) => async (page: Page) => {
  await page.goto('/about');
  await page.evaluate(
    ([mark, name, line, height]) => {
      document.body.innerHTML = `
        <div style="position:fixed;inset:0;z-index:99;background:var(--bg)">
          <div style="position:absolute;inset:0 0 0 38%;background:linear-gradient(90deg,var(--bg),transparent 46%),url(/scenes/theatre-2400.webp) 50% 30%/cover"></div>
          <div style="position:absolute;inset:0;display:grid;align-content:center;gap:14px;padding:0 44px;width:52%">
            <div style="display:flex;align-items:center;gap:12px;font-size:${height > 300 ? 44 : 40}px;font-weight:760;letter-spacing:-.04em">
              <img src="${mark}" alt="" width="52" height="52" style="border-radius:14px">${name}
            </div>
            <p style="margin:0;font-size:18px;line-height:1.4;text-wrap:balance">${line}</p>
          </div>
        </div>`;
    },
    [`data:image/svg+xml,${encodeURIComponent(iconSvg(0.8))}`, t.app.name, 'Five films for your taste and tonight’s mood. Open data, on your machine.', height] as const,
  );
};

const ART: readonly Shot[] = [
  { file: 'banner-dark.png', size: [1600, 480], page: 800, theme: 'dark', open: banner(240) },
  { file: 'banner-light.png', size: [1600, 480], page: 800, theme: 'light', open: banner(240) },
  { file: 'social-preview.png', size: [1280, 640], page: 640, theme: 'dark', open: banner(320) },
];

for (const { file, size, page: width, theme, open } of [...SHOTS, ...ART]) {
  const [fileWidth, fileHeight] = size;
  const height = Math.round((fileHeight * width) / fileWidth);
  test.describe(file, () => {
    const laptop = width >= 640;
    test.use({ viewport: { width, height }, isMobile: !laptop, hasTouch: !laptop, deviceScaleFactor: 2, colorScheme: theme, contextOptions: { reducedMotion: 'reduce' } });
    test('is drawn again', async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem('cinematch.theme', choice), theme);
      const start = await open(page);
      await page.evaluate(() => scrollTo(0, 0));
      const top = start ? (await start.boundingBox())!.y - 8 : 0;
      // A picture that starts further down needs a taller screen, or the tabs lie over its end.
      if (top) await page.setViewportSize({ width, height: Math.ceil(height + top + 100) });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
      });
      const shot = sharp(await page.screenshot({ clip: { x: 0, y: top, width, height } })).resize(fileWidth, fileHeight, { fit: 'fill' });
      await (file.endsWith('.png') ? shot.png({ palette: true, quality: 90 }) : shot.webp({ quality: 82 })).toFile(fileURLToPath(new URL(`../.github/assets/${file}`, import.meta.url)));
    });
  });
}
