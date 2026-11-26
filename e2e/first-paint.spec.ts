import { expect, test, type Page } from '@playwright/test';

/** The sum of layout shifts inside the Tonight hero from navigation start until the profile answered. */
async function heroShift(page: Page): Promise<number> {
  const profile = page.waitForResponse((r) => r.url().endsWith('/api/v1/profile'));
  await page.goto('/');
  await profile;
  // One more frame, so a shift caused by the answer is recorded.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(() => {
    const hero = document.querySelector('.hero');
    type Shift = PerformanceEntry & { value: number; sources?: Array<{ node?: Node | null }> };
    const entries = performance.getEntriesByType('layout-shift') as Shift[];
    return entries.filter((e) => e.sources?.some((s) => s.node && hero?.contains(s.node))).reduce((sum, e) => sum + e.value, 0);
  });
}

test('the first-visit banner is in the first paint and nothing below it moves', async ({ page }) => {
  expect(await heroShift(page)).toBe(0);
  await expect(page.getByTestId('first-run')).toBeVisible();
});

test('the "tuned by" line is in the first paint for a visitor with a profile', async ({ page }) => {
  await page.goto('/');
  for (const filmId of ['Q190525', 'Q20382729']) await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'love' } });
  // The first load after the marks stores the new summary; the next one paints from it.
  await heroShift(page);
  expect(await heroShift(page)).toBe(0);
  await expect(page.getByText(/^Tuned by 2 films/)).toBeVisible();
  await expect(page.getByTestId('first-run')).toBeHidden();
});
