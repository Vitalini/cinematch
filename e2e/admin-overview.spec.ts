import { expect, test } from '@playwright/test';
import { readFixture, readFixtureSeries } from '../src/db/load-fixture.ts';
import type { Overview } from '../src/server/admin/overview.ts';

test('overview counts match the fixture and all coverage bars show percentages in both themes', async ({ page }) => {
  const loaded = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/admin/overview');
  await page.goto('/admin');
  const response = await loaded;
  expect(response.ok()).toBe(true);
  const data = await response.json() as Overview;
  expect(data.counts.films).toBe(readFixture().length);
  expect(data.counts.series).toBe(readFixtureSeries().length);
  for (const [key, label] of Object.entries({ films: 'Films', series: 'Series', profiles: 'Profiles', marks: 'Marks' })) {
    const tile = page.locator('.stat-tile').filter({ has: page.getByText(label, { exact: true }) });
    await expect(tile.locator('.stat-value')).toHaveText(data.counts[key as keyof Overview['counts']].toLocaleString('en'));
  }
  await expect(page.getByRole('meter')).toHaveCount(8);
  for (const meter of await page.getByRole('meter').all()) {
    const value = Number(await meter.getAttribute('aria-valuenow'));
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(100);
    await expect(meter.locator('..').locator('.bar-value')).toHaveText(/^\d+(?:\.\d+)?%$/);
  }
  for (const theme of ['Light', 'Dark']) {
    await page.goto('/you');
    await page.getByRole('radio', { name: theme, exact: true }).check();
    await page.goto('/admin');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase());
    await expect(page.getByRole('heading', { name: 'Film coverage' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.getByRole('heading', { name: 'Series coverage' })).toBeVisible();
  }
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`the focus ring of every section tab is whole at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/admin');
    const tabs = page.locator('.admin-tabs a');
    await expect(tabs.first()).toBeVisible();
    for (const tab of await tabs.all()) {
      await tab.focus();
      // The ring is 3 px wide and stands 3 px off the tab.
      const room = await tab.evaluate((el) => {
        const [own, box] = [el.getBoundingClientRect(), el.closest('.admin-tabs')!.getBoundingClientRect()];
        return Math.min(own.left - box.left, own.top - box.top, box.right - own.right, box.bottom - own.bottom);
      });
      expect.soft(room, (await tab.textContent()) ?? '').toBeGreaterThanOrEqual(6);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
