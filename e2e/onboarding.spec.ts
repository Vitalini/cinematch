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
