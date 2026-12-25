import { expect, test, type Locator } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { faint } from './contrast.ts';
import { CONSUMER_ROUTES, fillProfile, openRoute } from './consumer-routes.ts';
import { askMood, openDetail, showPick } from './pick-helpers.ts';
import { openPacks, openTaste, ratingOf } from './taste.ts';

/** Every control is a full target, inside its card, and holds its whole label. */
async function expectWhole(controls: Locator, card: Locator) {
  await expect(controls.first()).toBeVisible();
  const edge = (await card.boundingBox())!;
  for (const control of await controls.all()) {
    const name = (await control.textContent())!;
    const box = (await control.boundingBox())!;
    expect.soft(box.height, `${name}: height`).toBeGreaterThanOrEqual(44);
    expect.soft(box.x, `${name}: left edge`).toBeGreaterThanOrEqual(edge.x);
    expect.soft(box.x + box.width, `${name}: right edge`).toBeLessThanOrEqual(edge.x + edge.width);
    // The text itself, not only its box: a label may be wider than the button that clips it.
    const text = await control.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const { left, right } = range.getBoundingClientRect();
      return { left, right, cut: el.scrollWidth > el.clientWidth };
    });
    expect.soft(text.cut, `${name}: cut`).toBe(false);
    expect.soft(text.left, `${name}: text starts inside`).toBeGreaterThanOrEqual(box.x);
    expect.soft(text.right, `${name}: text ends inside`).toBeLessThanOrEqual(box.x + box.width);
  }
}

for (const width of [360, 320]) {
  test.describe(`on a ${width} px phone`, () => {
    test.use({ viewport: { width, height: 740 } });

    test('no consumer screen scrolls sideways', async ({ page }) => {
      /** `innerWidth` grows with content that overflows, so the check is against the screen width. */
      const expectNoOverflow = async (screen: string) =>
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${screen}: page width`).toBeLessThanOrEqual(width);

      await page.goto('/onboarding');
      await expect(page.getByTestId('about-step')).toBeVisible();
      await page.getByTestId('about-more').click();
      await expectNoOverflow('the first questions');
      await fillProfile(page);
      for (const route of CONSUMER_ROUTES) {
        await openRoute(page, route);
        await expectNoOverflow(route[0]);
      }

      await page.goto('/');
      await page.getByRole('button', { name: /^Cozy/ }).click();
      await expect(page.getByTestId('film-card')).toHaveCount(5);
      await expectNoOverflow('picks');
      await page.getByTestId('request-change').click();
      await expectNoOverflow('the chooser over the picks');
      await page.getByTestId('filters-toggle').click();
      await expect(page.getByTestId('filters-panel')).toBeVisible();
      await expectNoOverflow('open limits');
    });

    test('the question takes at most three lines and no word in it is cut', async ({ page }) => {
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const title = page.getByRole('heading', { level: 1, name: 'What fits tonight?', exact: true });
      const { lines, left, right } = await title.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const box = range.getBoundingClientRect();
        return { lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)), left: box.left, right: box.right };
      });
      expect(lines).toBeLessThanOrEqual(3);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(width);
      for (const label of await page.locator('.mood-label').all()) {
        expect.soft(await label.evaluate((el) => el.scrollWidth - el.clientWidth), (await label.textContent())!).toBeLessThanOrEqual(0);
      }
    });

    test('a Taste row holds the three whole words and the packs wrap', async ({ page }) => {
      const rows = await openTaste(page);
      await page.evaluate(() => document.fonts.ready);
      const row = rows.first();
      await expect(row.getByRole('radio')).toHaveText([t.rating.loved, t.rating.ok, t.rating.not_for_me]);
      await ratingOf(row, t.rating.not_for_me).click();
      await expectWhole(row.getByRole('radio'), row);
      // One bar at every width: without the icons the words fit side by side.
      const tops = await row.getByRole('radio').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      expect(new Set(tops).size).toBe(1);
      await openPacks(page);
      await page.getByTestId('all-packs').click();
      const chips = page.getByTestId('pack-chips');
      await expectWhole(chips.getByRole('button'), chips);
      expect(await chips.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });

    test('a Taste row grows with a long title, and its text stays on the shade', async ({ page }) => {
      // The contrast is read without the text; a colour that fades out would still be there.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const title = 'The Assassination of Jesse James by the Coward Robert Ford and Other Stories';
      await page.route('**/api/v1/onboarding', async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        body.films[0].title = title;
        await route.fulfill({ response, json: body });
      });
      const rows = await openTaste(page);
      await page.evaluate(() => document.fonts.ready);
      const scene = rows.first().locator('.scene-row');
      await expect(scene.getByRole('heading')).toHaveText(title);
      await expect(scene.locator('img')).toHaveJSProperty('complete', true);
      const box = (await scene.boundingBox())!;
      expect(box.height).toBeGreaterThan(207);
      const words = (await scene.locator('.scene-text').boundingBox())!;
      expect(words.y).toBeGreaterThanOrEqual(box.y + 16);
      expect(await scene.getByRole('heading').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      expect(await faint(page, '.scene-row')).toEqual([]);
    });

    test('the card actions, the rating words and the detail are whole', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: /^Cozy/ }).click();
      const cards = page.getByTestId('film-card');
      await expect(cards).toHaveCount(5);
      await page.evaluate(() => document.fonts.ready);
      const card = cards.first();
      await expectWhole(card.locator('.card-actions button'), card);
      await card.locator('[data-action="watchlist"]').click();
      await expect(card.locator('[data-action="watchlist"]')).toHaveText(t.actions.onList);
      await expectWhole(card.locator('.card-actions button'), card);

      await card.getByRole('button', { name: t.actions.seen, exact: true }).click();
      await expect(card.getByRole('radio')).toHaveText([t.rating.loved, t.rating.ok, t.rating.not_for_me]);
      await expectWhole(card.getByRole('radio'), card);

      // Seen from the first card, the row of films is still whole.
      const thumbs = page.locator('.pick-thumb');
      await expect(thumbs).toHaveCount(5);
      for (const thumb of await thumbs.all()) {
        const box = (await thumb.boundingBox())!;
        expect.soft(box.width).toBeGreaterThanOrEqual(44);
        expect.soft(box.height).toBeGreaterThanOrEqual(44);
        expect.soft(box.x + box.width).toBeLessThanOrEqual(width);
      }

      const other = await showPick(page, 1);
      await openDetail(other);
      await expectWhole(other.getByRole('radio'), other);
      // The card hides what runs over its edge, so the page width alone would not show it.
      for (const part of await cards.all()) expect.soft(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  });
}

test('on the shortest phone the row of films ends over the dock', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await askMood(page);
  await page.evaluate(() => document.fonts.ready);
  const [films, dock] = [(await page.getByTestId('pick-thumbs').boundingBox())!, (await page.locator('.site-nav').boundingBox())!];
  expect(films.y + films.height).toBeLessThanOrEqual(dock.y);
});

for (const width of [320, 360, 390, 768]) {
  test(`with text at 200% the words of the three actions and of the dock stay in their boxes at ${width} px`, async ({ page }) => {
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = '200%')));
    await page.setViewportSize({ width, height: 844 });
    await askMood(page);
    await page.evaluate(() => document.fonts.ready);
    const buttons = page.locator('.card-actions > .action, .site-nav a').filter({ visible: true });
    await expect(buttons).toHaveCount(8);
    const out = () => buttons.evaluateAll((all) => all.flatMap((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const [words, box] = [range.getBoundingClientRect(), el.getBoundingClientRect()];
      // The area of a letter is higher than a close line.
      const spare = parseFloat(getComputedStyle(el).fontSize) / 8;
      const over = Math.max(words.right - box.right, box.left - words.left, words.bottom - box.bottom - spare, box.top - words.top - spare, box.right - innerWidth);
      return over > 0.5 ? [`${el.textContent!.trim()}: ${Math.round(over)} px`] : [];
    }));
    expect(await out()).toEqual([]);
    // "On my list" is longer than "Add to list".
    await page.locator('[data-action="watchlist"]').filter({ visible: true }).click();
    await expect(page.locator('[data-action="watchlist"]').filter({ visible: true })).toHaveText(t.actions.onList);
    expect(await out()).toEqual([]);
  });
}
