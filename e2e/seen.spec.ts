import { expect, test, type Page } from '@playwright/test';

const cards = (page: Page) => page.getByTestId('film-card');
const titles = async (page: Page) => Promise.all((await cards(page).all()).map(async (c) => (await c.getByRole('heading').textContent())!));
const toast = (page: Page) => page.getByTestId('toast');
const card = (page: Page, title: string) => cards(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) });

test('a seen tap on a pick saves at once; "Skip" rebuilds the picks and the film is in the history unrated', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page)).toHaveCount(5);
  const title = (await titles(page))[1]!;
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await card(page, title).getByRole('button', { name: 'Seen it' }).click();
  expect((await saved).request().postDataJSON()).toMatchObject({ kind: 'seen' });
  expect((await saved).request().postDataJSON().rating).toBeUndefined();
  await expect(card(page, title).getByRole('button', { name: 'Seen it' })).toHaveAttribute('aria-pressed', 'true');
  await expect(toast(page)).toContainText(`Marked ${title} as seen.`);

  await card(page, title).getByTestId('rating-picker').getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('.results.is-refreshing')).toHaveCount(0);
  await expect(cards(page).first()).toBeVisible();
  expect(await titles(page)).not.toContain(title);

  await page.getByRole('link', { name: 'History' }).click();
  const row = page.getByTestId('history').getByTestId('list-film').filter({ hasText: title });
  await expect(row.getByTestId('rating-select')).toHaveValue('');
});

test('a second tap takes the mark off, and the undo puts it back', async ({ page }) => {
  await page.goto('/search?q=arrival');
  const seen = card(page, 'Arrival').getByRole('button', { name: 'Seen it' });
  await seen.click();
  await expect(seen).toHaveAttribute('aria-pressed', 'true');
  await seen.click();
  await expect(seen).toHaveAttribute('aria-pressed', 'false');
  await expect(card(page, 'Arrival').getByTestId('rating-picker')).toHaveCount(0);
  await expect(toast(page)).toContainText('Took Arrival off your history.');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(seen).toHaveAttribute('aria-pressed', 'true');
  await expect(toast(page)).toContainText('Undone');
  await page.reload();
  await expect(card(page, 'Arrival').getByRole('button', { name: 'Seen it' })).toHaveAttribute('aria-pressed', 'true');
});

test('a seen tap on the watchlist moves the film to the history with its rating', async ({ page }) => {
  await page.goto('/search?q=memento');
  await card(page, 'Memento').getByRole('button', { name: 'Add to list' }).click();
  await expect(toast(page)).toContainText('Added Memento to your list.');

  await page.goto('/list');
  const watchlist = page.getByTestId('watchlist');
  await watchlist.getByRole('button', { name: 'Seen it' }).click();
  await watchlist.getByTestId('rating-picker').getByRole('button', { name: '7 out of 10' }).click();
  await expect(toast(page)).toContainText('Marked Memento as seen, 7/10.');
  await expect(watchlist.getByTestId('list-film')).toHaveCount(0);

  await page.goto('/history');
  await expect(page.getByTestId('history').getByTestId('list-film').filter({ hasText: 'Memento' }).getByTestId('rating-select')).toHaveValue('7');
});

test('"Seen it" on the taste screen counts as a mark', async ({ page }) => {
  await page.goto('/onboarding');
  const rows = page.getByTestId('onboarding-film');
  await expect(rows).toHaveCount(15);
  await rows.nth(0).getByRole('radio', { name: 'Seen it', exact: true }).click();
  await expect(rows.nth(0).getByRole('radio', { name: 'Seen it', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('progress')).toHaveText('1 of 10 marked');
});

test('the undo of a first seen mark also closes the rating offer', async ({ page }) => {
  await page.goto('/search?q=memento');
  const memento = card(page, 'Memento');
  await memento.getByRole('button', { name: 'Seen it' }).click();
  await expect(memento.getByTestId('rating-picker')).toBeVisible();
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(memento.getByRole('button', { name: 'Seen it' })).toHaveAttribute('aria-pressed', 'false');
  await expect(memento.getByTestId('rating-picker')).toHaveCount(0);
});

test('the undo of an un-mark puts an unrated love back as a love', async ({ page }) => {
  await page.goto('/search?q=memento');
  await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190525', kind: 'love' } });
  await page.reload();
  const seen = card(page, 'Memento').getByRole('button', { name: 'Seen it' });
  await expect(seen).toHaveAttribute('aria-pressed', 'true');
  await seen.click();
  await expect(seen).toHaveAttribute('aria-pressed', 'false');
  const restored = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  expect((await restored).request().postDataJSON()).toMatchObject({ filmId: 'Q190525', kind: 'love' });
  await expect(seen).toHaveAttribute('aria-pressed', 'true');
});
