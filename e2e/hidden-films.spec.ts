import { t } from '../src/i18n/index.ts';
import { expect, test, type Page } from '@playwright/test';

const FILM = { id: 'Q20382729', title: 'Arrival' };
const rows = (page: Page) => page.getByTestId('hidden-film');
const hide = async (page: Page) => expect((await page.request.post('/api/v1/reactions', { data: { filmId: FILM.id, kind: 'hide' } })).ok()).toBe(true);
/** Opens You and waits for its answers: the first ones set the device cookie, and a film hidden before that goes to another profile. */
const openYou = async (page: Page) => {
  await page.goto('/you');
  await expect(page.getByTestId('you')).toHaveAttribute('data-state', 'ready');
};
const hiddenIds = async (page: Page) => ((await (await page.request.get('/api/v1/profile/lists')).json()).hidden as { film: { id: string } }[]).map((e) => e.film.id);

test('Show again and Undo, each in the place of the last', async ({ page }) => {
  await page.goto('/you/hidden');
  await expect(page.getByTestId('hidden-empty')).toContainText(t.hidden.empty);
  await hide(page);
  await page.reload();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(`2016 · 116 min · ${t.genres.science_fiction}`);

  const show = page.getByRole('button', { name: t.hidden.showAgainLabel(FILM.title) });
  await show.click();
  await expect(rows(page)).toContainText(t.hidden.canComeBack);
  await expect(page.getByTestId('hidden-status')).toHaveText(t.hidden.shown(FILM.title));
  const undo = rows(page).getByRole('button', { name: t.actions.undo, exact: true });
  await expect(undo).toBeFocused();
  expect(await hiddenIds(page)).toEqual([]);

  await undo.click();
  await expect(show).toBeFocused();
  expect(await hiddenIds(page)).toEqual([FILM.id]);
  await page.reload();
  await expect(rows(page)).toHaveCount(1);
});

test('a failed list is never an empty one, and Try again loads it', async ({ page }) => {
  await openYou(page);
  await hide(page);
  await page.route('**/api/v1/profile/lists', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.goto('/you/hidden');
  const error = page.getByTestId('hidden-error');
  await expect(error).toBeVisible();
  await expect(page.getByText(t.hidden.empty)).toHaveCount(0);
  await page.unroute('**/api/v1/profile/lists');
  await error.getByRole('button').click();
  await expect(rows(page)).toHaveCount(1);
});

test('a change that fails says so in the row and can be tried again', async ({ page }) => {
  await openYou(page);
  await hide(page);
  await page.goto('/you/hidden');
  await page.route('**/api/v1/reactions', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.getByRole('button', { name: t.hidden.showAgainLabel(FILM.title) }).click();
  await expect(rows(page).getByRole('alert')).toHaveText(t.actions.failed);
  expect(await hiddenIds(page)).toEqual([FILM.id]);
  await page.unrouteAll();
  await rows(page).getByRole('button', { name: t.actions.tryAgain, exact: true }).click();
  await expect(rows(page)).toContainText(t.hidden.canComeBack);
  expect(await hiddenIds(page)).toEqual([]);
});
