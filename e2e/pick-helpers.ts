import { expect, type Locator, type Page } from '@playwright/test';

/** Every pick of the set, the four that are not open too. */
export const pickCards = (page: Page) => page.getByTestId('film-card');
/** The titles of picks. By tag: a card that is not open has no role. */
export const pickTitles = (page: Page) => pickCards(page).locator('h3');
export const titlesOf = (page: Page) => pickTitles(page).allTextContents();

/** Asks for the picks of a mood and waits for the five. */
export async function askMood(page: Page, mood = 'Cozy') {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(`^${mood}`) }).click();
  await expect(pickTitles(page)).toHaveCount(5);
}

/** Opens the n-th pick (from 0) from the row of films, when it is not open yet, and returns its card. */
export async function showPick(page: Page, n: number): Promise<Locator> {
  const card = pickCards(page).nth(n);
  if (!(await card.isVisible())) {
    const title = (await card.locator('h3').textContent())!;
    await page.getByTestId('pick-thumbs').getByRole('button', { name: title, exact: true }).click();
  }
  await expect(card).toBeVisible();
  return card;
}

/** Opens the detail of the open pick when it is closed. */
export async function openDetail(card: Locator) {
  const more = card.getByTestId('card-more');
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  await expect(card.getByTestId('card-details')).toBeVisible();
}
