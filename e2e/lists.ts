import { expect, type Locator, type Page } from '@playwright/test';

const HISTORY = '/list?view=history';

/** A film row of one of the lists, by its title. */
export const listRow = (page: Page, list: 'watchlist' | 'history' | 'not-this', title: string): Locator =>
  page.getByTestId(list).getByTestId(/^list-(film|series)$/).filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true, includeHidden: true }) });

/** A film row on Search, by its title. */
export const searchRow = (page: Page, title: string): Locator => page.getByTestId('search-film').filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true, includeHidden: true }) });

/** The tap area of a row: its text. */
export const openRow = (row: Locator) => row.locator('.film-row-open').click();

/** Opens History and expects each title with its rating word. */
export async function expectInHistory(page: Page, titles: Record<string, string>) {
  await page.goto(HISTORY);
  for (const [title, word] of Object.entries(titles)) await expect(listRow(page, 'history', title).getByTestId('row-rating')).toHaveText(word);
}
