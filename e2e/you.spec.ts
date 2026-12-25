import { t } from '../src/i18n/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { fillProfile } from './consumer-routes.ts';

const you = (page: Page) => page.getByTestId('you');
const ROWS = ['you-about', 'you-hidden', 'you-data', 'you-app'];

/** Every row has a value under its name. */
async function expectValues(page: Page) {
  for (const id of ROWS) await expect(page.getByTestId(id).locator('.link-row-value')).toHaveText(/\S/);
}

test('an empty profile has a value in every row', async ({ page }) => {
  await page.goto('/you');
  await expect(you(page)).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('you-rated')).toHaveText(t.you.rated(0));
  await expectValues(page);
  await expect(page.getByTestId('you-hidden')).toContainText(t.you.hidden(0));
  // Dark for a new visitor, whatever the device prefers.
  await expect(page.getByTestId('appearance').getByRole('radio', { name: t.theme.dark })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('a filled profile shows its present values, and each screen inside has a way back', async ({ page }) => {
  await fillProfile(page);
  expect((await page.request.patch('/api/v1/profile', { data: { birthYear: 1964 } })).ok()).toBe(true);
  await page.goto('/you');
  await expect(page.getByTestId('you-rated')).toHaveText(t.you.rated(5));
  await expect(page.getByTestId('you-about')).toContainText('Born 1964');
  await expect(page.getByTestId('you-hidden')).toContainText(t.you.hidden(1));
  await expectValues(page);
  for (const [open, url] of [
    [page.getByRole('link', { name: t.you.stats }), /\/stats$/],
    [page.getByTestId('you-about'), /\/onboarding\?about=edit$/],
    [page.getByTestId('you-hidden'), /\/you\/hidden$/],
    [page.getByTestId('you-data'), /\/you\/data$/],
    [page.getByTestId('you-app'), /\/about$/],
  ] as const) {
    await open.click();
    await expect(page).toHaveURL(url);
    await expect(page.locator('.site-nav [aria-current="page"]')).toHaveText(t.nav.you);
    await page.getByTestId('back-link').click();
    await expect(page).toHaveURL(/\/you$/);
  }
});

test('Light changes the theme at once and a reload keeps it; System gives it back to the device', async ({ page }) => {
  await page.goto('/you');
  const root = page.locator('html');
  const themeColors = () => page.locator('meta[name="theme-color"]').evaluateAll((els) => new Set(els.map((el) => (el as HTMLMetaElement).content)).size);
  await page.getByRole('radio', { name: t.theme.light, exact: true }).check();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('radio', { name: t.theme.light, exact: true })).toBeChecked();
  // The browser's own bar follows the choice on every screen, not only on this one.
  await page.goto('/list');
  await expect.poll(themeColors).toBe(1);
  await page.goto('/you');
  await page.getByRole('radio', { name: t.theme.system, exact: true }).check();
  await expect(root).not.toHaveAttribute('data-theme', /./);
  expect(await themeColors()).toBe(2);
  await page.reload();
  await expect(page.getByRole('radio', { name: t.theme.system, exact: true })).toBeChecked();
  await expect(root).not.toHaveAttribute('data-theme', /./);
});

test('the button in the header changes the theme on every screen, and the choice on You agrees', async ({ page }) => {
  await page.goto('/you');
  const root = page.locator('html');
  const choice = (name: string) => page.getByTestId('appearance').getByRole('radio', { name });
  await page.getByRole('button', { name: t.theme.toLight }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(choice(t.theme.light)).toBeChecked();
  await page.goto('/list');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: t.theme.toDark }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.goto('/you');
  await expect(choice(t.theme.dark)).toBeChecked();
});

test('a failed request keeps the rows and offers Try again', async ({ page }) => {
  await page.route('**/api/v1/profile', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.goto('/you');
  const error = page.getByTestId('you-error');
  await expect(error).toBeVisible();
  await expect(page.getByText(t.you.rated(0))).toHaveCount(0);
  await expectValues(page);
  await expect(page.getByTestId('you-hidden')).toContainText(t.you.failedValue);
  await page.unroute('**/api/v1/profile');
  await error.getByRole('button').click();
  await expect(you(page)).toHaveAttribute('data-state', 'ready');
});
