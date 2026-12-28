import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { fillProfile } from './consumer-routes.ts';
import { askMood, openDetail, pickCards } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openTaste, ratingOf } from './taste.ts';

/**
 * One picture of every screen in every state that has a look of its own, at a phone and a laptop
 * width in both themes: `<screen>-<state>-<width>-<theme>.png` in the folder `SHOTS_DIR`.
 */
interface State {
  name: string;
  /** Brings a new visitor to the state. */
  open(page: Page): Promise<void>;
  /** The whole page, not only what the screen shows first. */
  whole?: boolean;
  /** Also at 320 and 360 px, in the dark theme. */
  narrow?: boolean;
}

const RECOMMEND = '**/api/v1/recommend';
const LONG_TITLE = 'The Lord of the Rings: The Fellowship of the Ring';
const SAVED = [
  ['Q20382729', 'Because you loved Interstellar and like slow, thoughtful films'],
  ['Q190525', 'A tense story with a complex plot'],
  ['Q190908', undefined],
] as const;

/** Changes the picks of every answer before the page reads them. */
async function changePicks(page: Page, change: (items: Array<{ film: { title: string } }>) => unknown[]) {
  await page.route(RECOMMEND, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, items: change(body.items) } });
  });
}

const picks = async (page: Page) => {
  await fillProfile(page);
  await askMood(page);
};

const STATES: readonly State[] = [
  { name: 'tonight-start', narrow: true, open: async (page) => { await fillProfile(page); await page.goto('/'); await expect(page.locator('.taste-note')).toBeVisible(); } },
  {
    name: 'tonight-limits',
    whole: true,
    narrow: true,
    open: async (page) => {
      await fillProfile(page);
      await page.goto('/');
      await page.getByTestId('filters-toggle').click();
      await expect(page.getByTestId('filters-panel')).toBeVisible();
      await page.getByRole('radio', { name: t.familiarity.less, exact: true }).check();
    },
  },
  { name: 'picks-detail', whole: true, open: async (page) => { await picks(page); await openDetail(pickCards(page).first()); } },
  { name: 'picks-mood', narrow: true, open: picks },
  {
    name: 'picks-long-title',
    open: async (page) => {
      await changePicks(page, (items) => {
        items[0]!.film.title = LONG_TITLE;
        return items;
      });
      await picks(page);
    },
  },
  {
    name: 'picks-rating',
    whole: true,
    open: async (page) => {
      await picks(page);
      const card = pickCards(page).first();
      await card.getByRole('button', { name: t.actions.seen, exact: true }).click();
      await expect(card.getByRole('radio').first()).toBeVisible();
    },
  },
  {
    name: 'picks-loading',
    open: async (page) => {
      await fillProfile(page);
      // The answer never comes: the page closes with the request open.
      await page.route(RECOMMEND, () => {});
      await page.goto('/');
      await page.getByRole('button', { name: /^Cozy/ }).click();
      await expect(page.getByTestId('loading')).toBeVisible();
    },
  },
  {
    name: 'picks-failed',
    open: async (page) => {
      await fillProfile(page);
      await page.route(RECOMMEND, (route) => route.abort());
      await page.goto('/');
      await page.getByRole('button', { name: /^Cozy/ }).click();
      await expect(page.getByTestId('picks-error')).toBeVisible();
    },
  },
  {
    name: 'picks-short',
    whole: true,
    open: async (page) => {
      await fillProfile(page);
      await changePicks(page, (items) => items.slice(0, 3));
      await page.goto('/');
      await page.getByRole('button', { name: /^Cozy/ }).click();
      await expect(page.getByTestId('short-set')).toBeVisible();
    },
  },
  {
    name: 'picks-typed',
    open: async (page) => {
      await fillProfile(page);
      await page.goto('/');
      await page.getByLabel('Or in your own words').fill('like Arrival but newer, under two hours');
      await page.getByRole('button', { name: 'Find', exact: true }).click();
      await expect(page.getByTestId('understood-runtime')).toBeVisible({ timeout: 30_000 });
      await expect(pickCards(page).first()).toBeVisible();
    },
  },
  {
    name: 'picks-not-used',
    whole: true,
    narrow: true,
    open: async (page) => {
      await fillProfile(page);
      await page.goto('/');
      await page.getByLabel('Or in your own words').fill('a silent drama but newer, a hidden gem');
      await page.getByRole('button', { name: 'Find', exact: true }).click();
      await expect(page.getByTestId('understood-dropped')).toBeVisible({ timeout: 30_000 });
    },
  },
  {
    name: 'picks-none',
    whole: true,
    open: async (page) => {
      await fillProfile(page);
      await page.goto('/');
      await page.getByLabel('Or in your own words').fill('with kids under 60 minutes');
      await page.getByRole('button', { name: 'Find', exact: true }).click();
      await expect(page.getByTestId('empty')).toBeVisible({ timeout: 30_000 });
    },
  },
  {
    name: 'taste-rated',
    whole: true,
    narrow: true,
    open: async (page) => {
      const rows = await openTaste(page);
      for (const [i, level] of [t.rating.loved, t.rating.ok, t.rating.not_for_me].entries()) {
        const choice = ratingOf(rows.nth(i), level);
        await choice.click();
        await expect(choice).toHaveAttribute('aria-checked', 'true');
      }
    },
  },
  { name: 'search-found', whole: true, open: async (page) => { await page.goto('/search?q=the'); await expect(page.getByTestId('search-film').first()).toBeVisible(); } },
  { name: 'search-nothing', open: async (page) => { await page.goto('/search?q=zzqx'); await expect(page.getByTestId('search-empty')).toBeVisible(); } },
  {
    name: 'list-saved',
    whole: true,
    open: async (page) => {
      await startProfile(page);
      for (const [filmId] of SAVED) expect((await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'watchlist' } })).ok()).toBe(true);
      const reasons = new Map<string, string | undefined>(SAVED);
      await page.route('**/api/v1/profile/lists', async (route) => {
        const response = await route.fetch();
        const lists = await response.json();
        await route.fulfill({ response, json: { ...lists, watchlist: lists.watchlist.map((e: { film: { id: string } }) => ({ ...e, why: reasons.get(e.film.id) })) } });
      });
      await page.goto('/list');
      await expect(page.getByTestId('list-film')).toHaveCount(SAVED.length);
    },
  },
  { name: 'list-history', whole: true, open: async (page) => { await fillProfile(page); await page.goto('/list?view=history'); await expect(page.getByTestId('row-rating').first()).toBeVisible(); } },
  { name: 'releases-now', whole: true, narrow: true, open: async (page) => { await fillProfile(page); await page.goto('/new-releases'); await expect(page.getByTestId('release-row').first()).toBeVisible(); } },
  { name: 'releases-soon', whole: true, open: async (page) => { await page.goto('/new-releases?view=soon'); await expect(page.getByTestId('release-row').first()).toBeVisible(); } },
  { name: 'releases-short', open: async (page) => { await page.goto('/new-releases?company=kids'); await expect(page.getByTestId('releases-rated-only')).toBeVisible(); } },
  { name: 'releases-closed', open: async (page) => { await page.goto('/new-releases?view=soon&company=kids'); await expect(page.getByTestId('releases-soon-closed')).toBeVisible(); } },
  { name: 'list-empty', open: async (page) => { await page.goto('/list'); await expect(page.getByTestId('no-profile')).toBeVisible(); } },
  { name: 'you-home', whole: true, open: async (page) => { await fillProfile(page); await page.goto('/you'); await expect(page.getByTestId('you')).toHaveAttribute('data-state', 'ready'); await expect(page.getByTestId('badges')).toBeVisible(); await expect(page.getByTestId('you-time')).toHaveText(/\d/); } },
  { name: 'hidden-films', open: async (page) => { await fillProfile(page); await page.goto('/you/hidden'); await expect(page.getByTestId('hidden-film').first()).toBeVisible(); } },
  { name: 'stats-filled', whole: true, open: async (page) => { await fillProfile(page); await page.goto('/stats'); await expect(page.getByTestId('stats-film-ratings')).toBeVisible(); } },
  { name: 'about-page', whole: true, open: async (page) => { await page.goto('/about'); await expect(page.locator('h1')).toBeVisible(); } },
  { name: 'about-you-form', whole: true, open: async (page) => { await fillProfile(page); await page.goto('/onboarding?about=edit'); await expect(page.getByTestId('about-step')).toBeVisible(); } },
  { name: 'first-visit', open: async (page) => { await page.goto('/onboarding'); await expect(page.getByTestId('about-step')).toBeVisible(); } },
  { name: 'not-found', open: async (page) => { await page.goto('/no-such-page'); await expect(page.locator('h1')).toBeVisible(); } },
];

const SIZES = [
  { width: 390, height: 844, themes: ['light', 'dark'] },
  { width: 1440, height: 900, themes: ['light', 'dark'] },
  { width: 320, height: 740, themes: ['dark'], narrow: true },
  { width: 360, height: 740, themes: ['dark'], narrow: true },
] as const;

/** Waits for the fonts and for every picture near the screen. */
async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Two frames: the pictures come once their boxes are seen near the screen.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
  });
}

for (const { width, height, themes, ...size } of SIZES) {
  const laptop = width >= 1000;
  for (const theme of themes) {
    test.describe(`${width} px, ${theme}`, () => {
      test.use({ viewport: { width, height }, isMobile: !laptop, hasTouch: !laptop, deviceScaleFactor: 1, colorScheme: theme, contextOptions: { reducedMotion: 'reduce' } });
      for (const state of STATES.filter((s) => !('narrow' in size) || s.narrow)) {
        test(state.name, async ({ page }) => {
          await page.addInitScript((choice) => localStorage.setItem('cinematch.theme', choice), theme);
          await state.open(page);
          if (state.whole) {
            // Pictures far down the page are drawn only when the page comes near them.
            await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
            await settle(page);
          }
          await page.evaluate(() => scrollTo(0, 0));
          await settle(page);
          await page.screenshot({ path: join(process.env.SHOTS_DIR!, `${state.name}-${width}-${theme}.png`), fullPage: state.whole });
        });
      }
    });
  }
}
