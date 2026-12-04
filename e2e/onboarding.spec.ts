import { readFixture } from '../src/db/load-fixture.ts';
import { t } from '../src/i18n/index.ts';
import { expect, test } from '@playwright/test';

test('an un-mark made through "Edit" is kept at once, even under ten marks', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/onboarding');
  await page.getByTestId('about-step').getByTestId('about-skip').click();
  const rows = page.getByTestId('onboarding-film');
  await expect(rows).toHaveCount(30);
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
  await expect(page.getByTestId('progress')).toHaveText(t.onboarding.progress(9, 10));
  await expect(page.getByTestId('onboarding-continue')).toBeEnabled();

  await page.reload();
  const row = rows.filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(row.getByRole('radio', { name: t.rating.loved, exact: true })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('progress')).toHaveText(t.onboarding.progress(9, 10));
  expect(errors).toEqual([]);
});

test('a mark made again while its un-mark is still being saved is kept by "Show my picks"', async ({ page }) => {
  await page.goto('/onboarding');
  await page.getByTestId('about-step').getByTestId('about-skip').click();
  const rows = page.getByTestId('onboarding-film');
  await expect(rows).toHaveCount(30);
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
