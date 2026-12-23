import { expect, test, type Page } from '@playwright/test';
import { t } from '../src/i18n/index.ts';

const cards = (page: Page) => page.getByTestId('film-card');
const toast = (page: Page) => page.getByTestId('toast');
const card = (page: Page, title: string) => cards(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) });

test('one OK tap saves a pick to History and excludes it from the next picks', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page)).toHaveCount(5);
  const title = (await cards(page).nth(1).getByRole('heading').textContent())!;
  await card(page, title).locator('[data-action="seen"]').click();
  await expect(card(page, title).getByTestId('rating-choice')).toBeVisible();
  await expect(card(page, title).getByRole('radio').first()).toBeFocused();
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await card(page, title).getByRole('radio', { name: t.rating.ok, exact: true }).click();
  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({ kind: 'seen' });
  expect(response.request().postDataJSON().rating).toBeUndefined();
  await expect(card(page, title).getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(card(page, title).getByTestId('inline-message')).toContainText(t.rating.savedNext);
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
  await page.getByTestId('request-change').click();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  expect((await refreshed).ok()).toBe(true);
  await expect(cards(page).first()).toBeVisible();
  await expect(card(page, title)).toHaveCount(0);
  await page.goto('/history');
  const row = page.getByTestId('history').getByTestId('list-film').filter({ hasText: title });
  await expect(row.getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('change a rating, tap the checked level to clear, then undo restores it', async ({ page }) => {
  await page.goto('/search?q=arrival');
  const arrival = card(page, 'Arrival');
  await arrival.getByTestId('card-more').click();
  const loved = arrival.getByRole('radio', { name: t.rating.loved, exact: true });
  await arrival.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(toast(page)).toContainText(t.rating.saved('Arrival', t.rating.ok));
  await loved.click();
  await expect(toast(page)).toContainText(t.rating.saved('Arrival', t.rating.loved));
  await expect(arrival.getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'false');
  await loved.click();
  await expect(loved).toHaveAttribute('aria-checked', 'false');
  await expect(arrival.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(toast(page)).toContainText(t.rating.cleared('Arrival'));
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(loved).toHaveAttribute('aria-checked', 'true');
  await expect(toast(page)).toContainText('Undone');
  await page.reload();
  await arrival.getByTestId('card-more').click();
  await expect(loved).toHaveAttribute('aria-checked', 'true');
  await page.goto('/history');
  await expect(page.getByTestId('history').getByTestId('list-film').filter({ hasText: 'Arrival' }).getByRole('radio', { name: t.rating.loved, exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('rating a watchlisted film moves it to History; clearing restores My list', async ({ page }) => {
  await page.goto('/search?q=memento');
  await card(page, 'Memento').getByRole('button', { name: 'Add to list' }).click();
  await expect(toast(page)).toContainText('Added Memento to your list.');
  await page.goto('/list');
  const watchlist = page.getByTestId('watchlist');
  await watchlist.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(toast(page)).toContainText(t.rating.saved('Memento', t.rating.ok));
  // Rows stay in place until the next visit.
  await page.reload();
  await expect(watchlist.getByTestId('list-film')).toHaveCount(0);
  await page.goto('/history');
  const row = page.getByTestId('history').getByTestId('list-film').filter({ hasText: 'Memento' });
  await expect(row.getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'true');
  await row.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(toast(page)).toContainText(t.rating.cleared('Memento'));
  await page.reload();
  await expect(row).toHaveCount(0);
  await page.goto('/list');
  await expect(watchlist.getByTestId('list-film').filter({ hasText: 'Memento' })).toBeVisible();
});

test('an OK rating on Taste counts in the saved profile summary', async ({ page }) => {
  await page.goto('/onboarding');
  await page.getByTestId('about-step').getByTestId('about-skip').click();
  const rows = page.getByTestId('onboarding-film');
  await expect(rows).toHaveCount(30);
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await rows.first().getByRole('radio', { name: t.rating.ok, exact: true }).click();
  expect(await (await saved).json()).toMatchObject({ marked: 1 });
  await expect(rows.first().getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('progress')).toHaveText(t.onboarding.progress(1, 10));
});

test('undo of the first rating leaves all three levels unchecked', async ({ page }) => {
  await page.goto('/search?q=memento');
  const memento = card(page, 'Memento');
  await memento.getByTestId('card-more').click();
  await memento.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(toast(page)).toContainText(t.rating.saved('Memento', t.rating.ok));
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page)).toContainText('Undone');
  await expect(memento.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(memento.getByTestId('rating-choice')).toBeVisible();
  await page.reload();
  await memento.getByTestId('card-more').click();
  await expect(memento.getByRole('radio', { checked: true })).toHaveCount(0);
});

test('undo of a cleared legacy love restores its kind without a numeric rating', async ({ page }) => {
  await page.goto('/search?q=memento');
  await expect(card(page, 'Memento')).toBeVisible();
  await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190525', kind: 'love' } });
  await page.reload();
  await card(page, 'Memento').getByTestId('card-more').click();
  const loved = card(page, 'Memento').getByRole('radio', { name: t.rating.loved, exact: true });
  await expect(loved).toHaveAttribute('aria-checked', 'true');
  await loved.click();
  await expect(loved).toHaveAttribute('aria-checked', 'false');
  await expect(toast(page)).toContainText(t.rating.cleared('Memento'));
  const restored = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  const body = (await restored).request().postDataJSON();
  expect(body).toMatchObject({ filmId: 'Q190525', kind: 'love' });
  expect(body.rating).toBeUndefined();
  await expect(loved).toHaveAttribute('aria-checked', 'true');
});
