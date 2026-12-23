import { t } from '../src/i18n/index.ts';
import { expect, test, type Page } from '@playwright/test';

const cards = (page: Page) => page.getByTestId('film-card');
const card = (page: Page, title: string) => cards(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) });

test('the Search tab opens search; a typed title without its accent finds the film', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/\/search$/);
  const field = page.getByRole('searchbox', { name: 'Title or name' });
  await expect(field).toBeFocused();
  await field.fill('amelie');
  await expect(card(page, 'Amélie')).toBeVisible();
  await expect(page).toHaveURL(/\/search\?q=amelie$/);

  await card(page, 'Amélie').getByTestId('card-more').click();
  const seen = card(page, 'Amélie').getByRole('radio', { name: t.rating.ok, exact: true });
  await expect(seen).toHaveAttribute('aria-checked', 'false');
  await seen.click();
  await expect(seen).toHaveAttribute('aria-checked', 'true');
  await expect(seen).toContainText(t.rating.ok);
  await expect(page.getByTestId('toast')).toContainText(t.rating.saved('Amélie', t.rating.ok));
  // The status line sits at the top of a phone screen, clear of the rating controls below the rated card.
  const status = (await page.locator('.toast').boundingBox())!;
  const height = page.viewportSize()!.height;
  for (const box of await page.getByTestId('rating-choice').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))) {
    if (box.bottom <= 0 || box.top >= height) continue;
    expect(box.top >= status.y + status.height || box.bottom <= status.y).toBe(true);
  }
  await page.reload();
  await card(page, 'Amélie').getByTestId('card-more').click();
  await expect(card(page, 'Amélie').getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('a director’s name finds the films with the credit, and a query with no match says so', async ({ page }) => {
  await page.goto('/search?q=villeneuve');
  await expect(cards(page)).toHaveCount(4);
  await expect(cards(page).first()).toContainText('Directed by Denis Villeneuve');
  await page.getByRole('searchbox', { name: 'Title or name' }).fill('zzqx');
  await expect(page.getByTestId('search-empty')).toContainText('No titles match “zzqx”');
  await expect(cards(page)).toHaveCount(0);
});

test('"Not this" on a search result does not talk about the picks', async ({ page }) => {
  await page.goto('/search?q=memento');
  const toast = page.getByTestId('toast');
  await card(page, 'Memento').getByRole('button', { name: 'Not this' }).click();
  await expect(toast).toContainText('Fewer films like Memento from now on.');
  await expect(toast).not.toContainText('picks');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toContainText('Undone.');
  await expect(toast).not.toContainText('picks');
});

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('the Search tab opens the field, and the results are in the address', async ({ page }) => {
    await page.goto('/list?view=history');
    await page.getByRole('link', { name: t.nav.search, exact: true }).click();
    const field = page.getByRole('searchbox', { name: t.search.fieldLabel });
    await expect(field).toBeFocused();
    await field.fill('kikis delivery');
    await expect(page).toHaveURL(/\/search\?q=kikis(\+|%20)delivery$/);
    await expect(cards(page).first()).toContainText("Kiki's Delivery Service");
  });
});
