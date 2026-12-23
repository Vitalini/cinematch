import { readFixture } from '../src/db/load-fixture.ts';
import { t } from '../src/i18n/index.ts';
import { expect, test } from '@playwright/test';
import { openTaste, packProgress, ratingOf, showAllFilms, tasteRows } from './taste.ts';

test('an un-mark made through "Edit" is kept at once, even under ten marks', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())));
  page.on('pageerror', (e) => errors.push(e.message));
  const rows = await openTaste(page);
  await showAllFilms(page);
  const fixture = readFixture();
  const ids = await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-film-id')));
  const groups = ids.flatMap((id) => {
    const film = fixture.find((f) => f.id === id);
    expect(film).toBeDefined();
    return film!.series_qid ? [film!.series_qid] : [];
  });
  expect(new Set(groups).size).toBe(groups.length);
  for (let i = 0; i < 10; i++) await rows.nth(i).getByRole('radio', { name: i < 3 ? t.rating.loved : t.rating.ok, exact: true }).click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(t.tonight.tasteNote(3))).toBeVisible();
  // A client render of Tonight adds no script tag (development React logs an error for one).
  await expect(page.locator('.taste-note script')).toHaveCount(0);

  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  const first = rows.nth(0);
  const title = (await first.getByRole('heading').textContent())!;
  const love = first.getByRole('radio', { name: t.rating.loved, exact: true });
  await expect(love).toHaveAttribute('aria-checked', 'true');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'DELETE');
  await love.click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByTestId('progress')).toHaveText(`9 ${t.onboarding.total(9)}`);
  await expect(page.getByTestId('onboarding-continue')).toBeEnabled();

  await page.reload();
  const row = rows.filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(row.getByRole('radio', { name: t.rating.loved, exact: true })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('progress')).toHaveText(`9 ${t.onboarding.total(9)}`);
  expect(errors).toEqual([]);
});

test('a mark made again while its un-mark is still being saved is kept by "Show my picks"', async ({ page }) => {
  const rows = await openTaste(page);
  await showAllFilms(page);
  for (let i = 0; i < 11; i++) await rows.nth(i).getByRole('radio', { name: i < 3 ? t.rating.loved : t.rating.ok, exact: true }).click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('link', { name: 'Edit' }).click();
  const first = rows.nth(0);
  const title = (await first.getByRole('heading').textContent())!;
  const love = first.getByRole('radio', { name: t.rating.loved, exact: true });
  await expect(love).toHaveAttribute('aria-checked', 'true');
  // Hold the clear request to prove that navigation waits for the queued re-rating.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/reactions', async (route) => {
    if (route.request().method() === 'DELETE') await held;
    await route.continue();
  });
  const clearing = page.waitForRequest((r) => r.url().endsWith('/api/v1/reactions') && r.method() === 'DELETE');
  await love.click();
  await clearing;
  await love.click();
  await expect(love).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('onboarding-continue').click();
  setTimeout(release, 500);
  await expect(page).toHaveURL(/\/$/);

  await page.unroute('**/api/v1/reactions');
  await page.goto('/onboarding');
  const row = rows.filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(row.getByRole('radio', { name: t.rating.loved, exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('ratings of a row count at once, and the chosen part takes its rating back', async ({ page }) => {
  const rows = await openTaste(page);
  for (let i = 0; i < 6; i++) await ratingOf(rows.nth(i), i < 3 ? t.rating.loved : t.rating.ok).click();
  await expect(page.getByTestId('progress')).toHaveText(`6 ${t.onboarding.total(6)}`);
  await expect(packProgress(page)).toHaveText([t.onboarding.rated(6, 10), t.onboarding.loved(3, 10)]);
  await ratingOf(rows.nth(0), t.rating.loved).click();
  await expect(rows.nth(0).locator('[aria-checked="true"]')).toHaveCount(0);
  await expect(packProgress(page)).toHaveText([t.onboarding.rated(5, 10), t.onboarding.loved(2, 10)]);
});

test('a failed save shows its message in the row and leaves the other rows alone', async ({ page }) => {
  const rows = await openTaste(page);
  await ratingOf(rows.nth(1), t.rating.ok).click();
  await expect(page.getByTestId('progress')).toHaveText(`1 ${t.onboarding.total(1)}`);
  await page.route('**/api/v1/reactions', (route) => route.abort());
  await ratingOf(rows.nth(0), t.rating.loved).click();
  const message = rows.nth(0).getByTestId('inline-message');
  await expect(message).toContainText(t.actions.failed);
  await expect(page.getByTestId('inline-message')).toHaveCount(1);
  await expect(ratingOf(rows.nth(0), t.rating.loved)).toHaveAttribute('aria-checked', 'false');
  await expect(ratingOf(rows.nth(1), t.rating.ok)).toHaveAttribute('aria-checked', 'true');
  await page.unroute('**/api/v1/reactions');
  await message.getByRole('button', { name: t.actions.tryAgain }).click();
  await expect(ratingOf(rows.nth(0), t.rating.loved)).toHaveAttribute('aria-checked', 'true');
  await expect(message).toHaveCount(0);
  await expect(page.getByTestId('progress')).toHaveText(`2 ${t.onboarding.total(2)}`);
});

test('a film found by search is the first row with its rating in focus, and Undo takes the rating back', async ({ page }) => {
  const rows = await openTaste(page);
  await page.getByRole('searchbox', { name: t.onboarding.searchLabel, exact: true }).fill('Memento');
  await page.getByRole('button', { name: t.onboarding.searchFind, exact: true }).click();
  await page.getByRole('button', { name: t.onboarding.searchAddLabel('Memento'), exact: true }).click();
  await expect(rows.first().getByRole('heading')).toHaveText('Memento');
  await expect(rows).toHaveCount(7);
  await expect(page.getByTestId('film-search-added')).toBeVisible();
  const loved = ratingOf(rows.first(), t.rating.loved);
  await expect(loved).toBeFocused();
  await loved.click();
  await expect(page.getByTestId('progress')).toHaveText(`1 ${t.onboarding.total(1)}`);
  await rows.first().getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(loved).toHaveAttribute('aria-checked', 'false');
  await expect(loved).toBeFocused();
  await expect(page.getByTestId('progress')).toHaveText(`0 ${t.onboarding.total(0)}`);
  await page.getByTestId('film-search-undo').click();
  await expect(rows).toHaveCount(6);
});

test('with a mood chosen before, Tonight asks again only after the last save', async ({ page }) => {
  await openTaste(page);
  await page.getByRole('link', { name: t.nav.tonight, exact: true }).click();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  await page.getByRole('link', { name: t.nav.taste, exact: true }).click();
  const order: string[] = [];
  await page.route('**/api/v1/reactions', async (route) => {
    await new Promise((r) => setTimeout(r, 600));
    const response = await route.fetch();
    order.push('saved');
    await route.fulfill({ response });
  });
  page.on('request', (r) => void (r.url().endsWith('/api/v1/recommend') && order.push('asked')));
  await ratingOf(tasteRows(page).first(), t.rating.loved).click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  expect(order).toEqual(['saved', 'asked']);
});
