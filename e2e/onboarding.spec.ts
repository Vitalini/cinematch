import { expect, test } from '@playwright/test';

test('an un-mark made through "Edit" is kept at once, even under ten marks', async ({ page }) => {
  await page.goto('/onboarding');
  const rows = page.getByTestId('onboarding-film');
  await expect(rows).toHaveCount(15);
  for (let i = 0; i < 10; i++) await rows.nth(i).getByRole('radio', { name: i < 3 ? 'Love' : "Haven't seen", exact: true }).click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  const first = rows.nth(0);
  const title = (await first.getByRole('heading').textContent())!;
  const love = first.getByRole('radio', { name: 'Love', exact: true });
  await expect(love).toHaveAttribute('aria-checked', 'true');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/onboarding') && r.request().method() === 'POST');
  await love.click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByTestId('progress')).toHaveText('9 of 10 marked');
  await expect(page.getByTestId('onboarding-continue')).toBeDisabled();

  await page.reload();
  const row = rows.filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(row.getByRole('radio', { name: 'Love', exact: true })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('progress')).toHaveText('9 of 10 marked');
});

test('a mark made again while its un-mark is still being saved is kept by "Show my picks"', async ({ page }) => {
  await page.goto('/onboarding');
  const rows = page.getByTestId('onboarding-film');
  await expect(rows).toHaveCount(15);
  for (let i = 0; i < 11; i++) await rows.nth(i).getByRole('radio', { name: i < 3 ? 'Love' : "Haven't seen", exact: true }).click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('link', { name: 'Edit' }).click();
  const first = rows.nth(0);
  const title = (await first.getByRole('heading').textContent())!;
  const love = first.getByRole('radio', { name: 'Love', exact: true });
  await expect(love).toHaveAttribute('aria-checked', 'true');
  // Hold the clear-only request back, so the save below would reach the server first.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/onboarding', async (route) => {
    const body = route.request().postDataJSON() as { marks?: unknown[] } | null;
    if (route.request().method() === 'POST' && body?.marks?.length === 0) await held;
    await route.continue();
  });
  await love.click();
  await love.click();
  await expect(love).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('onboarding-continue').click();
  setTimeout(release, 500);
  await expect(page).toHaveURL(/\/$/);

  await page.unroute('**/api/v1/onboarding');
  await page.goto('/onboarding');
  const row = rows.filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(row.getByRole('radio', { name: 'Love', exact: true })).toHaveAttribute('aria-checked', 'true');
});
