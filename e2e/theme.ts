import { expect, test, type Page } from '@playwright/test';

export type Theme = 'light' | 'dark';

/** Opens every page in this theme. A visitor who chose none sees the dark one, whatever the device prefers. */
export const openIn = (page: Page, theme: Theme) => page.addInitScript((choice) => localStorage.setItem('cinematch.theme', choice), theme);

/** Runs the tests of this group in one theme, and checks that the page they ended on had it. */
export function inTheme(theme: Theme) {
  test.use({ colorScheme: theme });
  test.beforeEach(({ page }) => openIn(page, theme));
  test.afterEach(({ page }) => expect(page.locator('html')).toHaveAttribute('data-theme', theme));
}
