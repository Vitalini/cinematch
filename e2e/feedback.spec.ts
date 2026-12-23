import { t } from '../src/i18n/index.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';

const cards = (page: Page) => page.getByTestId('film-card');
const titleOf = async (card: Locator) => (await card.getByRole('heading', { level: 3 }).textContent())!;
const titles = async (page: Page) => Promise.all((await cards(page).all()).map(titleOf));
const toast = (page: Page) => page.getByTestId('toast');
/** The message on a pick card, or above the film that took a slot. */
const message = (page: Page) => page.getByTestId('inline-message');

/** Asks for cozy picks and waits for the cards. */
async function cozyPicks(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId('loading')).toHaveCount(0);
}

/** Waits until the single-card replacement has settled. */
async function settled(page: Page) {
  await expect(page.getByTestId('card-replacing')).toHaveCount(0);
  await expect(cards(page).first()).toBeVisible();
}

test('"Not this" and Hide put another film in the slot, and a hidden film can be unhidden', async ({ page }) => {
  await cozyPicks(page);
  const before = await titles(page);
  const notThis = before[2]!;

  const third = cards(page).nth(2);
  await third.getByRole('button', { name: t.actions.notThis, exact: true }).scrollIntoViewIfNeeded();
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(scrollY).toBeGreaterThan(0);
  await third.getByRole('button', { name: t.actions.notThis, exact: true }).click();
  await expect(message(page)).toContainText(t.actions.outOfPicks(notThis));
  await settled(page);
  const afterNotThis = await titles(page);
  expect(before).not.toContain(afterNotThis[2]);
  for (const i of [0, 1, 3, 4]) expect(afterNotThis[i]).toBe(before[i]);
  await expect(page.getByTestId('picks-status')).toHaveText(t.actions.outOfPicks(notThis));
  await expect(third.getByRole('heading', { level: 3 })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);

  const hidden = afterNotThis[0]!;
  await cards(page).first().getByTestId('card-more').click();
  await cards(page).first().getByRole('button', { name: t.actions.hide, exact: true }).click();
  await expect(message(page).first()).toContainText(t.actions.outOfPicks(hidden));
  await settled(page);
  const afterHide = await titles(page);
  expect(afterNotThis).not.toContain(afterHide[0]);
  expect(afterHide.slice(1)).toEqual(afterNotThis.slice(1));
  await expect(cards(page).first().getByRole('heading', { level: 3 })).toBeFocused();
  await expect(cards(page).first().getByRole('heading', { level: 3 })).toBeInViewport();
  await expect(toast(page)).toHaveCount(0);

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

test('Undo beside the replaced film brings the first one back to its slot', async ({ page }) => {
  await cozyPicks(page);
  const before = await titles(page);
  await cards(page).first().getByTestId('card-more').click();
  await cards(page).first().getByRole('button', { name: t.actions.hide, exact: true }).click();
  await expect(cards(page).first().getByRole('heading', { level: 3 })).not.toHaveText(before[0]!);
  await settled(page);
  await message(page).getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(cards(page).getByRole('heading', { level: 3 })).toHaveText(before);
  await expect(message(page)).toHaveText(t.actions.undoneOnly);
  await expect(page.getByTestId('picks-status')).toHaveText(t.actions.undoneOnly);
  await expect(cards(page).first().getByRole('heading', { level: 3 })).toBeFocused();
});

/** Counts the calls a press makes: the reactions saved and the picks asked for. */
function countCalls(page: Page) {
  const calls = { reactions: 0, picks: 0 };
  page.on('request', (r) => {
    if (r.method() !== 'POST') return;
    if (r.url().endsWith('/api/v1/reactions')) calls.reactions++;
    if (r.url().endsWith('/api/v1/recommend')) calls.picks++;
  });
  return calls;
}

test('when the other film does not load, "Try again" asks for it alone', async ({ page }) => {
  await cozyPicks(page);
  const before = await titles(page);
  const calls = countCalls(page);
  await page.route('**/api/v1/recommend', (route) => route.abort());
  await cards(page).nth(1).getByRole('button', { name: t.actions.notThis, exact: true }).click();
  await expect(cards(page).nth(1).getByRole('alert')).toHaveText(t.actions.replaceFailed);
  expect(await titles(page)).toEqual(before);
  await page.unroute('**/api/v1/recommend');
  Object.assign(calls, { reactions: 0, picks: 0 });
  await cards(page).nth(1).getByRole('button', { name: t.actions.tryAgain, exact: true }).click();
  await expect(cards(page).nth(1).getByRole('heading', { level: 3 })).not.toHaveText(before[1]!);
  await expect(message(page)).toContainText(t.actions.outOfPicks(before[1]!));
  expect(calls).toEqual({ reactions: 0, picks: 1 });
});

test('when the choice does not save, "Try again" saves it and then asks for another film', async ({ page }) => {
  await cozyPicks(page);
  const before = await titles(page);
  const calls = countCalls(page);
  await page.route('**/api/v1/reactions', (route) => route.abort());
  await cards(page).nth(1).getByRole('button', { name: t.actions.notThis, exact: true }).click();
  await expect(cards(page).nth(1).getByRole('alert')).toHaveText(t.actions.failed);
  expect(calls).toEqual({ reactions: 1, picks: 0 });
  await page.unroute('**/api/v1/reactions');
  await cards(page).nth(1).getByRole('button', { name: t.actions.tryAgain, exact: true }).click();
  await expect(cards(page).nth(1).getByRole('heading', { level: 3 })).not.toHaveText(before[1]!);
  await expect(message(page)).toContainText(t.actions.outOfPicks(before[1]!));
  expect(calls).toEqual({ reactions: 2, picks: 1 });
});

test('with no other film the old card stays and offers the limits', async ({ page }) => {
  await cozyPicks(page);
  const before = await titles(page);
  await page.route('**/api/v1/recommend', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), items: [] } });
  });
  await cards(page).nth(1).getByRole('button', { name: t.actions.notThis, exact: true }).click();
  await expect(cards(page).nth(1).getByTestId('inline-message')).toContainText(t.tonight.noReplacement);
  await settled(page);
  expect(await titles(page)).toEqual(before);
  await expect(page.getByTestId('filters-panel')).toBeHidden();
  await cards(page).nth(1).getByRole('button', { name: t.tonight.changeLimits, exact: true }).click();
  await expect(page.getByTestId('filters-panel')).toBeVisible();
  await expect(page.getByTestId('filters-toggle')).toBeFocused();
});

test('the detail opens inside the card, on the same address', async ({ page }) => {
  await cozyPicks(page);
  const address = page.url();
  const card = cards(page).first();
  await card.getByTestId('card-more').click();
  await expect(card.getByTestId('card-more')).toHaveAttribute('aria-expanded', 'true');
  const details = card.getByTestId('card-details');
  await expect(details).toBeVisible();
  await expect(details.locator('.feel-scales > li')).toHaveCount(4);
  await expect(details.locator('.card-excerpt')).toBeVisible();
  await expect(details.getByTestId('rating-choice')).toBeVisible();
  // The line on the card is not said twice.
  const line = (await card.getByTestId('film-why').textContent())!.replace(t.card.whyIntro, '').trim();
  expect(await details.locator('.card-reasons li').allTextContents()).not.toContain(line);
  expect(page.url()).toBe(address);
});

test('watchlist add and remove, and a seen film with its rating in the history', async ({ page }) => {
  await cozyPicks(page);
  const [listed, seen] = await titles(page);

  const add = cards(page).nth(0).getByRole('button', { name: 'Add to list' });
  const onList = cards(page).nth(0).getByRole('button', { name: t.actions.onList, exact: true });
  await add.click();
  await expect(onList).toHaveAttribute('aria-pressed', 'true');
  // A second press takes it off, and Undo puts it back.
  await onList.click();
  await expect(message(page)).toContainText(t.actions.removedHere);
  await expect(add).toHaveAttribute('aria-pressed', 'false');
  await message(page).getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(message(page)).toHaveText(t.actions.undoneOnly);
  await expect(onList).toHaveAttribute('aria-pressed', 'true');

  await cards(page).nth(1).getByRole('button', { name: t.actions.seen, exact: true }).click();
  await expect(cards(page).nth(1).getByRole('radio').first()).toBeFocused();
  await cards(page).nth(1).getByRole('radio', { name: t.rating.loved, exact: true }).click();
  await expect(cards(page).nth(1).getByTestId('inline-message')).toContainText(t.rating.savedNext);
  await settled(page);
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
  await page.getByTestId('request-change').click();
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
  await cards(page).first().getByTestId('card-more').click();
  await expect(cards(page).first()).toContainText(t.reasons.similarToSeed('Arrival'));
  const whys = await page.getByTestId('film-why').allTextContents();
  expect(whys).toHaveLength(5);
  for (const why of whys) expect(why.replace(t.card.whyIntro, '').trim()).not.toBe('');

  await page.getByRole('button', { name: /^Shorter/ }).click();
  await expect(page.getByRole('list', { name: 'Understood' })).toContainText('shorter');
  await expect(cards(page).first()).toBeVisible();
  for (const meta of await page.locator('.card-facts').allTextContents()) {
    // Arrival runs 116 minutes; "shorter" keeps films at least 10 minutes shorter.
    expect(Number(meta.match(/(\d+) min/)![1])).toBeLessThanOrEqual(106);
  }
  // The 48-film fixture has no film close to Arrival under 106 minutes, so the true reason is the runtime.
  const shorter = cards(page).first();
  if (await shorter.getByTestId('card-more').getAttribute('aria-expanded') === 'false') await shorter.getByTestId('card-more').click();
  const minutes = Number((await shorter.locator('.card-facts').textContent())!.match(/(\d+) min/)![1]);
  await expect(shorter).toContainText(t.reasons.runtimeFit(minutes, 106));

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
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await cards(page).first().getByRole('button', { name: t.actions.watchlist }).click();
  expect((await saved).ok()).toBe(true);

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
