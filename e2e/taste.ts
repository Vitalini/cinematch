import { expect, type Locator, type Page } from '@playwright/test';

/** Taste shows six films first; the starting pack of the fixture has thirty. */
export const ROWS_SHOWN = 6;
export const STARTING_PACK = 30;

export const tasteRows = (page: Page) => page.getByTestId('onboarding-film');

/** Opens Taste on a first visit, past the About you form. */
export async function openTaste(page: Page): Promise<Locator> {
  await page.goto('/onboarding');
  await page.getByTestId('about-step').getByTestId('about-skip').click();
  await expect(tasteRows(page)).toHaveCount(ROWS_SHOWN);
  return tasteRows(page);
}

/** Opens the films after the first six. */
export async function showAllFilms(page: Page, count = STARTING_PACK) {
  await page.getByTestId('show-more').click();
  await expect(tasteRows(page)).toHaveCount(count);
}

export const ratingOf = (row: Locator, level: string) => row.getByRole('radio', { name: level, exact: true });

/** The two numbers of the chosen pack. */
export const packProgress = (page: Page) => page.locator('.pack-progress').getByTestId('badge-progress');

/** Opens one of the two panels over the films, when it is closed. */
async function openPanel(page: Page, toggle: 'packs-toggle' | 'search-toggle') {
  const button = page.getByTestId(toggle);
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}
export const openPacks = (page: Page) => openPanel(page, 'packs-toggle');
export const openSearch = (page: Page) => openPanel(page, 'search-toggle');

/** A theme pack, behind "All packs" when it is not one of the first three. */
export async function choosePack(page: Page, theme: string): Promise<Locator> {
  await openPacks(page);
  const chip = page.locator(`[data-testid="theme-chip"][data-theme="${theme}"]`);
  if (!(await chip.isVisible())) await page.getByTestId('all-packs').click();
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  return chip;
}
