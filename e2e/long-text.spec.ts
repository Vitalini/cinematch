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

    test('an unbroken title widens nothing in the search for a film of "About you"', async ({ page }) => {
      await page.goto('/onboarding?about=edit');
      await page.getByTestId('about-more').click();
      await page.getByTestId('about-film-search').fill(UNBROKEN);
      await expect(page.locator('.search-results')).toContainText(t.onboarding.searchEmpty);
      await expectWrapped(page, width, 'About you');
      await page.getByTestId('about-film-search').fill(`memento ${UNBROKEN}`);
      await page.waitForLoadState('networkidle');
      await expectWrapped(page, width, 'About you, closest');
    });
  });
}

test('the request field says that it is full, until the text is shorter', async ({ page }) => {
  await page.goto('/');
  const note = page.getByTestId('text-full');
  await request(page).focus();
  await page.keyboard.insertText(`comedy ${'funny '.repeat(49)}under 60 minutes, no romance`);
  await expect(request(page)).toHaveValue(/^.{300}$/);
  await expect(note).toHaveText(t.fieldFull(300));
  await expect(page.locator('[aria-live="polite"]').filter({ has: note })).toHaveCount(1);
  await request(page).press('Backspace');
  await expect(note).toHaveCount(0);
});

test('the title field holds what the server reads and says that it is full', async ({ page }) => {
  await page.goto('/search');
  const note = page.getByTestId('text-full');
  await field(page).focus();
  await page.keyboard.insertText(`${'qzvmjk '.repeat(14)}Night in Kyoto`);
  const kept = `${'qzvmjk '.repeat(14)}Ni`;
  await expect(field(page)).toHaveValue(kept);
  await expect(note).toHaveText(t.fieldFull(100));
  await expect(page.getByTestId('search-empty')).toContainText(t.search.empty(kept));
  await field(page).press('Backspace');
  await expect(note).toHaveCount(0);

  // An address can hold more than the field takes.
  await page.goto(`/search?q=${encodeURIComponent(`${kept}ght in Kyoto`)}`);
  await expect(field(page)).toHaveValue(kept);
  await expect(note).toBeVisible();
});

test('a paste cut inside an emoji leaves no half of it, and the field still says that it is full', async ({ page }) => {
  for (const [path, input, max] of [['/', request(page), 300], ['/search', field(page), 100]] as const) {
    await page.goto(path);
    const note = page.getByTestId('text-full');
    const short = 'a'.repeat(max - 1);
    await input.focus();
    await page.keyboard.insertText(short);
    await expect(input).toHaveValue(short);
    await expect(note).toHaveCount(0);
    await input.fill('');
    await page.keyboard.insertText(`${short}\u{1F600} and more`);
    await expect(input).toHaveValue(short);
    await expect(note).toHaveText(t.fieldFull(max));
    await page.keyboard.press('Backspace');
    await expect(note).toHaveCount(0);
    // An emoji alone finds no room either.
    await page.keyboard.insertText('a');
    await expect(note).toHaveCount(0);
    await page.keyboard.insertText('\u{1F600}');
    await expect(input).toHaveValue(short);
    await expect(note).toBeVisible();
  }
});
