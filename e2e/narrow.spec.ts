import { expect, test } from '@playwright/test';
import { CONSUMER_ROUTES, fillProfile, openRoute } from './consumer-routes.ts';

for (const width of [360, 320]) {
  test.describe(`on a ${width} px phone`, () => {
    test.use({ viewport: { width, height: 740 } });

    test('no consumer screen scrolls sideways', async ({ page }) => {
      /** `innerWidth` grows with content that overflows, so the check is against the screen width. */
      const expectNoOverflow = async (screen: string) =>
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${screen}: page width`).toBeLessThanOrEqual(width);

      await page.goto('/onboarding');
      await expect(page.getByTestId('about-step')).toBeVisible();
      await page.getByTestId('about-more').click();
      await expectNoOverflow('the first questions');
      await fillProfile(page);
      for (const route of CONSUMER_ROUTES) {
        await openRoute(page, route);
        await expectNoOverflow(route[0]);
      }

      await page.goto('/');
      await page.getByRole('button', { name: /^Cozy/ }).click();
      await expect(page.getByTestId('film-card')).toHaveCount(5);
      await expectNoOverflow('picks');
      await page.getByTestId('filters-toggle').click();
      await expect(page.getByTestId('filters-panel')).toBeVisible();
      await expectNoOverflow('open filters');
    });
  });
}
