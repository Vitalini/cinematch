import { expect, test, type Page } from '@playwright/test';
import { t } from '../src/i18n/index.ts';

const UNBROKEN = 'W'.repeat(175);
const field = (page: Page) => page.getByRole('searchbox', { name: t.search.fieldLabel });
const request = (page: Page) => page.getByRole('textbox', { name: t.tonight.textLabel });

/** The page is as wide as the screen, and no line with the typed text leaves its box. */
async function expectWrapped(page: Page, width: number, screen: string) {
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${screen}: page width`).toBeLessThanOrEqual(width);
  const outside = await page.locator('main :is(p, li, button, span)').evaluateAll((all) =>
    all
      .filter((el) => el.checkVisibility() && [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.includes('WWW')))
      // One line cut with an ellipsis is meant so.
      .filter((el) => getComputedStyle(el).textOverflow !== 'ellipsis' && el.closest('.visually-hidden') === null)
      .filter((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().right > el.parentElement!.getBoundingClientRect().right + 1;
      })
      .map((el) => `${el.tagName} ${el.className}`),
  );
  expect.soft(outside, `${screen}: text outside its box`).toEqual([]);
}

for (const width of [390, 1290]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test('an unbroken title widens neither the message nor the recent searches', async ({ page }) => {
      await page.goto('/search');
      await field(page).fill(UNBROKEN);
      await field(page).press('Enter');
      await expect(page.getByTestId('search-empty')).toBeVisible();
      await expectWrapped(page, width, 'no result');
      await field(page).fill('');
      await expect(page.getByTestId('recent-searches')).toContainText('WWW');
      await expectWrapped(page, width, 'recent');
      await page.reload();
      await expect(page.getByTestId('recent-searches')).toContainText('WWW');
      await expectWrapped(page, width, 'recent after a reload');
      for (const name of [t.search.submit, t.search.clearRecentLabel]) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
    });

    test('an unbroken request widens nothing on Tonight', async ({ page }) => {
      for (const text of [UNBROKEN, `a comedy on ${UNBROKEN}`, `a comedy, no ${UNBROKEN}`, `like ${UNBROKEN}`]) {
        await page.goto('/');
        await request(page).fill(text);
        await request(page).press('Enter');
        await expect(page.getByTestId('folded-request')).toBeVisible();
        await expect(page.locator('main')).toContainText(/Not used|WWW.*WWW/);
        await page.waitForLoadState('networkidle');
        await expectWrapped(page, width, text.slice(0, 16));
      }
    });
  });
}
