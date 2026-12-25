import { expect, test, type Page } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { expectInHistory, listRow, openRow, searchRow } from './lists.ts';
import { pickCards as cards, pickTitles, showPick } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openTaste } from './taste.ts';

/** The message in a row of Search, and what is read out. */
const message = (page: Page) => page.getByTestId('inline-message');
const said = (page: Page) => page.getByTestId('lists-status');
const card = (page: Page, title: string) => cards(page).filter({ has: page.locator(`h3:text-is(${JSON.stringify(title)})`) });

test('one OK tap saves a pick to History and excludes it from the next picks', async ({ page }) => {
  await startProfile(page);
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page)).toHaveCount(5);
  const title = (await pickTitles(page).nth(1).textContent())!;
  await showPick(page, 1);
  const marked = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await card(page, title).locator('[data-action="seen"]').click();
  await expect(card(page, title).getByTestId('rating-choice')).toBeVisible();
  await expect(card(page, title).getByRole('radio').first()).toBeFocused();
  expect((await marked).request().postDataJSON()).toMatchObject({ kind: 'watched' });
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await card(page, title).getByRole('radio', { name: t.rating.ok, exact: true }).click();
  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({ kind: 'seen' });
  expect(response.request().postDataJSON().rating).toBeUndefined();
  await expect(card(page, title).getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(card(page, title).getByTestId('inline-message')).toContainText(t.rating.savedNext);
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
  await page.getByTestId('request-change').click();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  expect((await refreshed).ok()).toBe(true);
  await expect(cards(page).first()).toBeVisible();
  await expect(card(page, title)).toHaveCount(0);
  await expectInHistory(page, { [title]: t.rating.ok });
});

test('"Seen it" is saved without an opinion, takes one later, and goes away with "Not seen yet"', async ({ page }) => {
  await startProfile(page);
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page)).toHaveCount(5);
  const title = (await pickTitles(page).nth(1).textContent())!;
  await showPick(page, 1);
  const pick = card(page, title);
  const inline = pick.getByTestId('inline-message');
  const ratings = async () => ((await (await page.request.get('/api/v1/profile')).json()) as { marked: number }).marked;
  await pick.locator('[data-action="seen"]').click();
  await expect(inline).toContainText(t.rating.seen);
  await expect(page.getByTestId('picks-status')).toHaveText(t.rating.seen);
  await expect(pick.getByRole('radio', { checked: true })).toHaveCount(0);
  expect(await ratings()).toBe(0);

  // Undo of a rating goes back to the mark, and Undo of the mark to the actions.
  await pick.getByRole('radio', { name: t.rating.loved, exact: true }).click();
  await expect(inline).toContainText(t.rating.savedNext);
  expect(await ratings()).toBe(1);
  await inline.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(inline).toContainText(t.rating.seen);
  await expect(pick.getByRole('radio', { checked: true })).toHaveCount(0);
  await inline.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(inline).toHaveText(t.actions.undoneOnly);
  await pick.locator('[data-action="seen"]').click();
  await expect(inline).toContainText(t.rating.seen);

  // The film is in History and does not come back in the next picks.
  const next = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
  await page.getByTestId('request-change').click();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  expect((await next).ok()).toBe(true);
  await expect(cards(page).first()).toBeVisible();
  await expect(card(page, title)).toHaveCount(0);
  await expectInHistory(page, { [title]: t.rating.unrated });

  // Search shows the mark and takes it away.
  await page.goto(`/search?q=${encodeURIComponent(title)}`);
  const found = searchRow(page, title).first();
  await expect(found.getByTestId('row-line')).toHaveText(t.search.seen);
  await openRow(found);
  const unsee = found.locator('[data-action="not_seen"]');
  expect((await unsee.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await unsee.click();
  await expect(message(page)).toContainText(t.rating.cleared(title));
  await expect(found.getByTestId('row-line')).toHaveCount(0);
  await page.goto('/list?view=history');
  // The profile holds no mark at all now.
  await expect(page.getByTestId('no-profile')).toBeVisible();
});

test('change a rating, tap the checked level to clear, then undo restores it', async ({ page }) => {
  await page.goto('/search?q=arrival');
  const arrival = searchRow(page, 'Arrival');
  await openRow(arrival);
  const loved = arrival.getByRole('radio', { name: t.rating.loved, exact: true });
  await arrival.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(message(page)).toContainText(t.rating.saved('Arrival', t.rating.ok));
  await loved.click();
  await expect(message(page)).toContainText(t.rating.saved('Arrival', t.rating.loved));
  await expect(arrival.getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'false');
  await loved.click();
  await expect(loved).toHaveAttribute('aria-checked', 'false');
  await expect(arrival.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(message(page)).toContainText(t.rating.cleared('Arrival'));
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(loved).toHaveAttribute('aria-checked', 'true');
  await expect(said(page)).toContainText('Undone');
  await page.reload();
  await openRow(arrival);
  await expect(loved).toHaveAttribute('aria-checked', 'true');
  await expectInHistory(page, { Arrival: t.rating.loved });
});

test('rating a watchlisted film moves it to History; clearing restores My list', async ({ page }) => {
  await page.goto('/search?q=memento');
  await searchRow(page, 'Memento').locator('[data-action="watchlist"]').click();
  await expect(message(page)).toContainText('Added Memento to your list.');
  await page.goto('/list');
  const saved = listRow(page, 'watchlist', 'Memento');
  await saved.getByRole('button', { name: t.lists.seenLabel('Memento'), exact: true }).click();
  await saved.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(saved.getByTestId('inline-message')).toContainText(t.lists.moved);
  // Rows stay in place until the next visit.
  await page.reload();
  await expect(page.getByTestId('watchlist')).toContainText(t.lists.savedEmpty);
  await expectInHistory(page, { Memento: t.rating.ok });
  const row = listRow(page, 'history', 'Memento');
  await openRow(row);
  await row.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(row.getByTestId('inline-message')).toContainText(t.lists.removed);
  await page.reload();
  await expect(page.getByTestId('history')).toContainText(t.lists.historyEmpty);
  await expect(row).toHaveCount(0);
  await page.goto('/list');
  await expect(saved).toBeVisible();
});

test('an OK rating on Taste counts in the saved profile summary', async ({ page }) => {
  await startProfile(page);
  const rows = await openTaste(page);
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await rows.first().getByRole('radio', { name: t.rating.ok, exact: true }).click();
  expect(await (await saved).json()).toMatchObject({ marked: 1 });
  await expect(rows.first().getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('progress')).toHaveText(`1 ${t.onboarding.total(1)}`);
});

test('undo of the first rating leaves all three levels unchecked', async ({ page }) => {
  await page.goto('/search?q=memento');
  const memento = searchRow(page, 'Memento');
  await openRow(memento);
  await memento.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(message(page)).toContainText(t.rating.saved('Memento', t.rating.ok));
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(said(page)).toContainText('Undone');
  await expect(memento.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(memento.getByTestId('rating-choice')).toBeVisible();
  await page.reload();
  await openRow(memento);
  await expect(memento.getByRole('radio', { checked: true })).toHaveCount(0);
});

test('undo of a cleared legacy love restores its kind without a numeric rating', async ({ page }) => {
  await page.goto('/search?q=memento');
  await expect(searchRow(page, 'Memento')).toBeVisible();
  await startProfile(page);
  await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190525', kind: 'love' } });
  await page.reload();
  await openRow(searchRow(page, 'Memento'));
  const loved = searchRow(page, 'Memento').getByRole('radio', { name: t.rating.loved, exact: true });
  await expect(loved).toHaveAttribute('aria-checked', 'true');
  await loved.click();
  await expect(loved).toHaveAttribute('aria-checked', 'false');
  await expect(message(page)).toContainText(t.rating.cleared('Memento'));
  const restored = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await message(page).getByRole('button', { name: 'Undo' }).click();
  const body = (await restored).request().postDataJSON();
  expect(body).toMatchObject({ filmId: 'Q190525', kind: 'love' });
  expect(body.rating).toBeUndefined();
  await expect(loved).toHaveAttribute('aria-checked', 'true');
});
