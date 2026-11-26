import { expect, test } from '@playwright/test';
import { ADMIN_TEST_TOKEN } from './admin-helpers.ts';

test('token mode refuses anonymous and wrong-token access, accepts login and revokes it on logout', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'More pages and the theme' }).click();
  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);
  expect((await page.request.get('/api/admin/overview')).status()).toBe(401);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login$/);
  await page.getByLabel('Admin token', { exact: true }).fill('wrong-token');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText('The token is not correct.', { exact: true })).toBeVisible();
  await page.getByLabel('Admin token', { exact: true }).fill(ADMIN_TEST_TOKEN);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  expect((await page.request.get('/api/admin/overview')).status()).toBe(200);
  const cookie = (await page.context().cookies()).find((c) => c.name === 'cm_admin');
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  await page.getByRole('button', { name: 'More pages and the theme' }).click();
  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  expect((await page.request.get('/api/admin/overview')).status()).toBe(401);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login$/);
  await page.getByRole('button', { name: 'More pages and the theme' }).click();
  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);
});


test('the token login has 44 px controls and no sideways page scroll at 390 px', async ({ page }) => {
  await page.goto('/admin/login');
  await expect(page.getByLabel('Admin token', { exact: true })).toBeVisible();
  const sizes = await page.locator('a[href], button, input:not([type="hidden"]), select').evaluateAll((controls) => controls.map((el) => {
    const { width, height } = el.getBoundingClientRect();
    return { label: el.getAttribute('aria-label') ?? el.textContent, width, height };
  }).filter(({ width, height }) => width > 0 && height > 0));
  expect(sizes.filter(({ width, height }) => Math.min(width, height) < 44)).toEqual([]);
  expect(page.viewportSize()?.width).toBe(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
