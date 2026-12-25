import { t } from '../src/i18n/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { expectInHistory, listRow, openRow, searchRow } from './lists.ts';
import { askMood as cozyPicks, openDetail, pickCards as cards, pickTitles, showPick, titlesOf as titles } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';

/** The message on a pick card. */
const message = (page: Page) => page.getByTestId('inline-message');

/** Waits until the single-card replacement has settled. */
async function settled(page: Page) {
  await expect(page.getByTestId('card-replacing')).toHaveCount(0);
  await expect(cards(page)).toHaveCount(5);
}

test('"Not this" and Hide put another film in the slot, and only the hidden one is in Hidden films', async ({ page }) => {
  await cozyPicks(page);
  const before = await titles(page);
  const notThis = before[2]!;

  const third = await showPick(page, 2);
  const scrollY = await page.evaluate(() => (window.scrollTo(0, 80), window.scrollY));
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
  const first = await showPick(page, 0);
  await openDetail(first);
  await first.getByRole('button', { name: t.actions.hide, exact: true }).click();
  await expect(message(page).first()).toContainText(t.actions.outOfPicks(hidden));
  await settled(page);
  const afterHide = await titles(page);
  expect(afterNotThis).not.toContain(afterHide[0]);
  expect(afterHide.slice(1)).toEqual(afterNotThis.slice(1));
  await expect(cards(page).first().getByRole('heading', { level: 3 })).toBeFocused();
  await expect(cards(page).first().getByRole('heading', { level: 3 })).toBeInViewport();

  await page.getByRole('link', { name: t.nav.you, exact: true }).click();
  await expect(page.getByTestId('you-hidden')).toContainText(t.you.hidden(1));
  await page.getByTestId('you-hidden').click();
  await expect(page.getByTestId('hidden-film')).toHaveCount(1);
  await expect(page.getByTestId('hidden')).toContainText(hidden);
  await page.goto('/list?view=history');
  await expect(page.getByTestId('not-this')).toContainText(notThis);
  await expect(page.getByTestId('not-this')).not.toContainText(hidden);
  await expect(page.getByTestId('hidden')).toHaveCount(0);
});

test('a second replacement holds the line the first Undo can still bring back', async ({ page }) => {
  await cozyPicks(page);
  const held: string[][] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/v1/recommend')) held.push((r.postDataJSON() as { taken: Array<{ filmId: string }> }).taken.map((l) => l.filmId));
  });
  const first = (await pickTitles(page).first().getAttribute('id'))!.replace('film-', '');
  for (const [n, count] of [[0, 1], [1, 2]] as const) {
    await (await showPick(page, n)).getByRole('button', { name: t.actions.notThis, exact: true }).click();
    await expect(message(page)).toHaveCount(count);
    await settled(page);
  }
  expect(held[0]).not.toContain(first);
  expect(held.at(-1)).toContain(first);
});

test('Undo beside the replaced film brings the first one back to its slot', async ({ page }) => {
  await cozyPicks(page);
  const before = await titles(page);
  await openDetail(cards(page).first());
  await cards(page).first().getByRole('button', { name: t.actions.hide, exact: true }).click();
  await expect(cards(page).first().getByRole('heading', { level: 3 })).not.toHaveText(before[0]!);
  await settled(page);
  await message(page).getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(pickTitles(page)).toHaveText(before);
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

test('Undo of "Not this" keeps the rating and the list mark of the film', async ({ page }) => {
  await cozyPicks(page);
  const film = (await titles(page))[1]!;
  const card = await showPick(page, 1);
  const list = card.locator('[data-action="watchlist"]');
  await openDetail(card);
  await card.getByRole('radio', { name: t.rating.loved, exact: true }).click();
  await expect(message(page)).toContainText(t.rating.savedNext);
  await list.click();
  await expect(list).toHaveText(t.actions.onList);
  await card.getByRole('button', { name: t.actions.notThis, exact: true }).click();
  await expect(message(page)).toContainText(t.actions.outOfPicks(film));
  await settled(page);
  await message(page).getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(pickTitles(page).nth(1)).toHaveText(film);
  await expect(card.getByRole('radio', { name: t.rating.loved, exact: true }).first()).toBeChecked();
  await expectInHistory(page, { [film]: t.rating.loved });
  await page.goto('/list');
  await expect(listRow(page, 'watchlist', film)).toBeVisible();
});

test('when the other film does not load, "Try again" asks for it alone', async ({ page }) => {
  await cozyPicks(page);
  const before = await titles(page);
  const calls = countCalls(page);
  await page.route('**/api/v1/recommend', (route) => route.abort());
  await (await showPick(page, 1)).getByRole('button', { name: t.actions.notThis, exact: true }).click();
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
  await startProfile(page);
  await cozyPicks(page);
  const before = await titles(page);
  const calls = countCalls(page);
  await page.route('**/api/v1/reactions', (route) => route.abort());
  await (await showPick(page, 1)).getByRole('button', { name: t.actions.notThis, exact: true }).click();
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
  await (await showPick(page, 1)).getByRole('button', { name: t.actions.notThis, exact: true }).click();
  await expect(cards(page).nth(1).getByTestId('inline-message')).toContainText(t.tonight.noReplacement);
  await settled(page);
  expect(await titles(page)).toEqual(before);
  await expect(page.getByTestId('filters-panel')).toBeHidden();
  await cards(page).nth(1).getByRole('button', { name: t.tonight.changeLimits, exact: true }).click();
  await expect(page.getByTestId('filters-panel')).toBeVisible();
  await expect(page.getByTestId('filters-toggle')).toBeFocused();
});

test('the detail stands open in the card, and its button closes it on the same address', async ({ page }) => {
  await cozyPicks(page);
  const address = page.url();
  const card = cards(page).first();
  const more = card.getByTestId('card-more');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  const details = card.getByTestId('card-details');
  await expect(details).toBeVisible();
  await expect(details.locator('.feel-scales > li')).toHaveCount(4);
  await expect(details.locator('.card-excerpt')).toBeVisible();
  await expect(details.getByTestId('rating-choice')).toBeVisible();
  // The line on the card is not said twice.
  const line = (await card.getByTestId('film-why').textContent())!.replace(t.card.whyIntro, '').trim();
  expect(await details.locator('.card-reasons li').allTextContents()).not.toContain(line);
  await more.click();
  await expect(details).toBeHidden();
  await more.click();
  await expect(details).toBeVisible();
  expect(page.url()).toBe(address);
});

test('watchlist add and remove, and a seen film with its rating in the history', async ({ page }) => {
  // The line of a card is kept with the picks of a profile.
  await startProfile(page);
  await cozyPicks(page);
  const [listed, seen] = await titles(page);
  const why = (await cards(page).nth(0).getByTestId('film-why').textContent())!.replace(t.card.whyIntro, '').trim();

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

  await (await showPick(page, 1)).getByRole('button', { name: t.actions.seen, exact: true }).click();
  await expect(cards(page).nth(1).getByRole('radio').first()).toBeFocused();
  await cards(page).nth(1).getByRole('radio', { name: t.rating.loved, exact: true }).click();
  await expect(cards(page).nth(1).getByTestId('inline-message')).toContainText(t.rating.savedNext);
  await settled(page);
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
  await page.getByTestId('request-change').click();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  expect((await refreshed).ok()).toBe(true);
  await expect(cards(page).first()).toBeVisible();
  await expect(pickTitles(page).filter({ hasText: seen! })).toHaveCount(0);

  // The saved film keeps the line of its card; a rating moves it to History, and Undo brings both back.
  await page.getByRole('link', { name: t.nav.list, exact: true }).click();
  const row = listRow(page, 'watchlist', listed!);
  await expect(page.getByTestId('watchlist').getByTestId('list-film')).toHaveCount(1);
  await expect(row.getByTestId('row-line')).toHaveText(why);
  await row.getByRole('button', { name: t.lists.seenLabel(listed!), exact: true }).click();
  await expect(row.getByRole('radio').first()).toBeFocused();
  await expect(row.getByTestId('row-line')).toHaveCount(0);
  await row.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(row.getByTestId('inline-message')).toContainText(t.lists.moved);
  const undo = row.getByRole('button', { name: t.actions.undo, exact: true });
  await expect(undo).toBeFocused();
  await undo.click();
  // The rating is taken back first: the film is still marked as seen, and its own Undo is there again.
  await expect(row.getByTestId('inline-message')).toContainText(t.rating.seen);
  await expect(row.getByRole('radio', { checked: true })).toHaveCount(0);
  await undo.click();
  await expect(row.getByTestId('row-line')).toHaveText(why);
  await page.reload();
  await expect(row.getByTestId('row-line')).toHaveText(why);

  await page.getByRole('link', { name: t.lists.views.history, exact: true }).click();
  const rated = listRow(page, 'history', seen!);
  await expect(rated.getByTestId('row-rating')).toHaveText(t.rating.loved);
  await openRow(rated);
  await rated.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(rated.getByTestId('inline-message')).toContainText(t.lists.saved);
  await expectInHistory(page, { [seen!]: t.rating.ok });
});

test('"Films like this" from a detail: the film in the bar, four toggles, and picks asked again', async ({ page }) => {
  await page.goto('/search?q=arrival');
  const arrival = searchRow(page, 'Arrival');
  await openRow(arrival);
  await arrival.getByTestId('films-like-this').click();
  await expect(page).toHaveURL(/\/\?like=Q20382729$/);
  await expect(page.getByTestId('folded-name')).toHaveText('Like Arrival (2016)');
  await expect(cards(page)).toHaveCount(5);
  // Only a pick among the closest films names it; every card still says why it is there.
  await expect(cards(page).first()).toContainText(t.reasons.similarToSeed('Arrival'));
  const whys = await page.getByTestId('film-why').allTextContents();
  expect(whys).toHaveLength(5);
  for (const why of whys) expect(why.replace(t.card.whyIntro, '').trim()).not.toBe('');

  const toggles = page.getByRole('list', { name: t.tonight.understood }).locator('[data-modifier]');
  await expect(toggles).toHaveText(['Lighter', 'Darker', 'Shorter', 'Newer']);
  const press = async (id: string) => {
    const answer = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
    await page.locator(`[data-modifier="${id}"]`).click();
    const response = await answer;
    expect(response.ok()).toBe(true);
    await expect(page.locator(`[data-modifier="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
    return response.request().postDataJSON();
  };
  expect(await press('lighter')).toMatchObject({ seed: { filmId: 'Q20382729', modifiers: ['lighter'] } });
  expect(await press('shorter')).toMatchObject({ seed: { filmId: 'Q20382729', modifiers: ['lighter', 'shorter'] } });
  await expect(cards(page).first()).toBeVisible();
  await expect.poll(async () => {
    const facts = await page.locator('.card-head .card-facts').allTextContents();
    return facts.length > 0 && facts.every((line) => Number(line.match(/(\d+)\s+min/)![1]) <= 106);
  }).toBe(true);

  // Another film starts without the toggles of the last one.
  await page.goto('/search?q=die%20hard');
  await page.getByTestId('search-like').click();
  await expect(page.getByTestId('folded-name')).toContainText('Like Die Hard');
  await expect(page.locator('[data-modifier][aria-pressed="true"]')).toHaveCount(0);
});

test('an unknown film opens the chooser with a note, and the old address goes to Search', async ({ page }) => {
  await page.goto('/?like=Q999999999');
  await expect(page.getByTestId('like-unknown')).toHaveText(t.tonight.unknownFilm);
  await expect(page.locator('.mood').first()).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await page.goto('/similar');
  await expect(page).toHaveURL(/\/search$/);
});

test('deleting the profile asks first, names what goes and leaves nothing', async ({ page }) => {
  await startProfile(page);
  await cozyPicks(page);
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await cards(page).first().getByRole('button', { name: t.actions.watchlist }).click();
  expect((await saved).ok()).toBe(true);

  await page.goto('/you/data');
  const data = page.getByTestId('reset');
  const action = data.getByRole('button', { name: t.reset.action, exact: true });
  await action.click();
  const dialog = data.getByRole('alertdialog');
  await expect(dialog).toContainText(t.reset.saved(1));
  await dialog.getByRole('button', { name: t.reset.cancel, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(action).toBeFocused();
  await page.goto('/list');
  await expect(page.getByTestId('watchlist').getByTestId('list-film')).toHaveCount(1);

  await page.goto('/you/data');
  await action.click();
  await action.click();
  await expect(data).toContainText(t.reset.done);
  await expect(dialog).toHaveCount(0);
  await expect(data.getByRole('link', { name: t.notFound.home })).toBeFocused();

  await page.goto('/list');
  await expect(page.getByTestId('no-profile')).toBeVisible();
});
