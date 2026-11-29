import { t } from '../src/i18n/index.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';

const cards = (page: Page) => page.getByTestId('film-card');
const titleOf = async (card: Locator) => (await card.getByRole('heading').textContent())!;
const titles = async (page: Page) => Promise.all((await cards(page).all()).map(titleOf));
const toast = (page: Page) => page.getByTestId('toast');

/** Asks for cozy picks and waits for the cards. */
async function cozyPicks(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId('loading')).toHaveCount(0);
}

/** Waits until a reaction has rebuilt the list. */
async function settled(page: Page) {
  await expect(page.locator('.results.is-refreshing')).toHaveCount(0);
  await expect(cards(page).first()).toBeVisible();
}

test('hide and "not this" rebuild the picks, and a hidden film can be unhidden', async ({ page }) => {
  await cozyPicks(page);
  const before = await titles(page);
  const hidden = before[0]!;

  await cards(page).first().getByRole('button', { name: 'Hide', exact: true }).click();
  await expect(toast(page)).toContainText(`${hidden} is hidden`);
  await settled(page);
  const afterHide = await titles(page);
  expect(afterHide).not.toContain(hidden);
  expect(afterHide).not.toEqual(before);

  const notThis = afterHide[0]!;
  await cards(page).first().getByRole('button', { name: 'Not this', exact: true }).click();
  await expect(toast(page)).toContainText(`Fewer films like ${notThis}`);
  await settled(page);
  expect((await titles(page))[0]).not.toBe(notThis);

  await page.getByRole('link', { name: 'History' }).click();
  const hiddenList = page.getByTestId('hidden');
  await expect(hiddenList.getByTestId('list-film')).toHaveCount(1);
  await expect(hiddenList).toContainText(hidden);
  await expect(page.getByTestId('not-this')).toContainText(notThis);
  await hiddenList.getByRole('button', { name: `Unhide ${hidden}` }).click();
  await expect(toast(page)).toContainText('Saved.');
  await expect(hiddenList.getByTestId('list-film')).toHaveCount(0);
  await expect(hiddenList).toContainText('No hidden films.');
});

test('the hide undo on the status line brings the film back', async ({ page }) => {
  await cozyPicks(page);
  const hidden = (await titles(page))[0]!;
  await cards(page).first().getByRole('button', { name: 'Hide', exact: true }).click();
  await settled(page);
  expect(await titles(page)).not.toContain(hidden);
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page)).toContainText('Undone');
  await settled(page);
  expect(await titles(page)).toContain(hidden);
});

test('watchlist add and remove, and a seen film with its rating in the history', async ({ page }) => {
  await cozyPicks(page);
  const [listed, seen] = await titles(page);

  const add = cards(page).nth(0).getByRole('button', { name: 'Add to list' });
  await add.click();
  await expect(cards(page).nth(0).getByRole('button', { name: 'On your list' })).toHaveAttribute('aria-pressed', 'true');
  await expect(toast(page)).toContainText(`Added ${listed} to your list.`);

  await cards(page).nth(1).getByRole('radio', { name: t.rating.loved, exact: true }).click();
  await expect(toast(page)).toContainText(t.rating.saved(seen!, t.rating.loved));
  await settled(page);
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  expect((await refreshed).ok()).toBe(true);
  await expect(cards(page).first()).toBeVisible();
  await expect(cards(page).filter({ has: page.getByRole('heading', { name: seen!, exact: true }) })).toHaveCount(0);
  expect(await titles(page)).not.toContain(seen);

  await page.getByRole('link', { name: 'My list' }).click();
  const watchlist = page.getByTestId('watchlist');
  await expect(watchlist.getByTestId('list-film')).toHaveCount(1);
  await expect(watchlist).toContainText(listed!);
  await watchlist.getByRole('button', { name: `Remove ${listed}` }).click();
  await expect(watchlist.getByTestId('list-film')).toHaveCount(0);
  await expect(watchlist).toContainText('Your list is empty.');

  await page.getByRole('link', { name: 'History' }).click();
  const row = page.getByTestId('history').getByTestId('list-film').filter({ hasText: seen! });
  await expect(row.getByRole('radio', { name: t.rating.loved, exact: true })).toHaveAttribute('aria-checked', 'true');
  await row.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(toast(page)).toContainText(t.rating.saved(seen!, t.rating.ok));
  await page.reload();
  await expect(page.getByTestId('history').getByTestId('list-film').filter({ hasText: seen! }).getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('similar to a film: title suggestions, five cards with reasons, and a modifier', async ({ page }) => {
  await page.goto('/similar');
  const search = page.getByRole('combobox', { name: 'A film you liked' });
  await search.fill('Arriv');
  await expect(page.getByRole('option', { name: /Arrival/ })).toBeVisible();
  await search.press('ArrowDown');
  await search.press('ArrowUp');
  await search.press('Enter');
  await expect(page.getByTestId('seed-chosen')).toContainText('Arrival');
  await expect(cards(page)).toHaveCount(5);
  // Only a pick among the seed's closest films names it; every card still says why it is there.
  await expect(page.getByTestId('film-why').first()).toContainText('In the spirit of Arrival');
  for (const why of await page.getByTestId('film-why').allTextContents()) expect(why.trim()).not.toBe('');

  await page.getByRole('button', { name: /^Shorter/ }).click();
  await expect(page.getByRole('list', { name: 'Understood' })).toContainText('shorter');
  await expect(cards(page).first()).toBeVisible();
  for (const meta of await page.locator('.card-meta').allTextContents()) {
    // Arrival runs 116 minutes; "shorter" keeps films at least 10 minutes shorter.
    expect(Number(meta.match(/(\d+) min/)![1])).toBeLessThanOrEqual(106);
  }
  // The 48-film fixture has no film close to Arrival under 106 minutes, so the true reason is the runtime.
  await expect(page.getByTestId('film-why').first()).toContainText('inside your 106-minute limit');

  // A new film starts without the modifiers set for the last one.
  await page.getByRole('button', { name: 'Change film' }).click();
  await expect(page.getByRole('button', { name: /^Shorter/ })).toHaveAttribute('aria-pressed', 'false');
  // The old film's picks leave the screen until the new film has its own.
  await expect(cards(page)).toHaveCount(0);
  await expect(page.getByText('Choose a film to see five that are close to it.')).toBeVisible();
  await page.getByRole('combobox', { name: 'A film you liked' }).fill('Die Hard');
  await page.getByRole('option', { name: /Die Hard/ }).click();
  await expect(page.getByTestId('seed-chosen')).toContainText('Die Hard');
  await expect(page.getByRole('list', { name: 'Understood' })).toContainText('Like Die Hard');
  await expect(page.getByRole('list', { name: 'Understood' })).not.toContainText('shorter');
});

test('reset deletes the profile after a confirmation on the page', async ({ page }) => {
  await cozyPicks(page);
  await cards(page).first().getByRole('button', { name: 'Add to list' }).click();
  await expect(toast(page)).toContainText('Added');

  await page.goto('/history');
  const reset = page.getByTestId('reset');
  // Reset follows the lists and year field in the current History layout.
  await expect(reset).toBeVisible();
  expect((await reset.boundingBox())!.y).toBeGreaterThan((await page.getByTestId('history').boundingBox())!.y);
  await reset.getByRole('button', { name: 'Reset my profile' }).scrollIntoViewIfNeeded();
  await expect(reset.getByRole('button', { name: 'Reset my profile' })).toBeInViewport();
  await reset.getByRole('button', { name: 'Reset my profile' }).click();
  await expect(reset.getByRole('alertdialog')).toContainText('Delete everything on this device?');
  await reset.getByRole('button', { name: 'Keep my profile' }).click();
  await expect(reset.getByRole('alertdialog')).toHaveCount(0);

  await reset.getByRole('button', { name: 'Reset my profile' }).click();
  await reset.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(reset).toContainText('Your profile was reset.');
  await expect(page.getByTestId('no-profile')).toBeVisible();

  await page.goto('/list');
  await expect(page.getByTestId('no-profile')).toBeVisible();
});
