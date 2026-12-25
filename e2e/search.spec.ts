import { expect, test, type Page } from '@playwright/test';
import { readFixture } from '../src/db/load-fixture.ts';
import { t } from '../src/i18n/index.ts';
import { openRow, searchRow } from './lists.ts';

const field = (page: Page) => page.getByRole('searchbox', { name: t.search.fieldLabel });
const group = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const message = (page: Page) => page.getByTestId('inline-message');

test('a new profile starts with the field alone; a title typed without its accent finds the film', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: t.nav.search, exact: true }).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(field(page)).toBeVisible();
  await expect(page.locator('.search-group')).toHaveCount(0);
  await field(page).fill('amelie');
  const amelie = searchRow(page, 'Amélie');
  await expect(amelie).toBeVisible();
  await expect(page).toHaveURL(/\/search\?q=amelie$/);

  await openRow(amelie);
  const ok = amelie.getByRole('radio', { name: t.rating.ok, exact: true });
  await ok.click();
  await expect(ok).toHaveAttribute('aria-checked', 'true');
  await expect(message(page)).toContainText(t.rating.saved('Amélie', t.rating.ok));
  await expect(amelie.getByTestId('row-line')).toContainText(t.search.rated.ok);
  await page.reload();
  await expect(amelie.getByTestId('row-line')).toContainText(t.search.rated.ok);
});

test('the start offers the recent searches and the films this profile loved', async ({ page }) => {
  await page.goto('/search?q=memento');
  await expect(searchRow(page, 'Memento')).toBeVisible();
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190525', kind: 'love' } })).ok()).toBe(true);
  await page.goto('/search');
  await expect(group(page, t.search.loved).getByRole('link', { name: t.search.filmsLike('Memento', 2000) })).toHaveAttribute('href', '/?like=Q190525');
  await group(page, t.search.recent).getByRole('button', { name: 'memento', exact: true }).click();
  await expect(field(page)).toHaveValue('memento');
  await expect(searchRow(page, 'Memento')).toBeVisible();

  await field(page).fill('');
  await group(page, t.search.recent).getByRole('button', { name: t.search.clearRecentLabel }).click();
  await expect(group(page, t.search.recent)).toHaveCount(0);
  await expect(group(page, t.search.loved)).toBeVisible();
  await page.reload();
  await expect(group(page, t.search.loved)).toBeVisible();
  await expect(group(page, t.search.recent)).toHaveCount(0);
});

test('"Add to list" changes the row in place, and Undo takes it back', async ({ page }) => {
  await page.goto('/search?q=memento');
  const row = searchRow(page, 'Memento');
  const add = row.locator('[data-action="watchlist"]');
  await expect(add).toHaveText(t.actions.watchlist);
  await add.click();
  await expect(add).toHaveText(t.actions.onList);
  await expect(row.getByTestId('row-line')).toHaveText(t.search.onList);
  await expect(message(page)).toContainText(t.actions.added('Memento'));
  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(add).toHaveText(t.actions.watchlist);
  await add.click();
  await expect(add).toHaveText(t.actions.onList);
  await page.reload();
  await expect(row.getByTestId('row-line')).toHaveText(t.search.onList);
});

test('a hidden film leaves its row, which keeps Undo', async ({ page }) => {
  await page.goto('/search?q=memento');
  const row = searchRow(page, 'Memento');
  await openRow(row);
  await row.getByRole('button', { name: t.actions.hide, exact: true }).click();
  await expect(row.getByTestId('inline-message')).toContainText(t.actions.hidden('Memento'));
  await expect(row.locator('[data-action="watchlist"]')).toHaveCount(0);
  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(row.locator('[data-action="watchlist"]')).toBeVisible();
});

test('a director’s name gives one person row that opens the films, and a query with no match says so', async ({ page }) => {
  await page.goto('/search?q=villeneuve');
  await expect(page.getByTestId('search-film').first()).toContainText(t.search.directedBy('Denis Villeneuve'));
  const person = page.getByTestId('search-person');
  await expect(person).toHaveCount(1);
  await expect(person).toContainText(`${t.search.role.director} · ${t.search.filmCount(4)}`);
  await person.click();
  await expect(page).toHaveURL(/\/search\?person=Q\d+$/);
  await expect(group(page, 'Denis Villeneuve').getByTestId('search-film')).toHaveCount(4);
  await field(page).fill('zzqx');
  await expect(page.getByTestId('search-empty')).toContainText(t.search.empty('zzqx'));
  await expect(page.getByTestId('search-film')).toHaveCount(0);
  await expect(page.getByRole('link', { name: t.search.toTonight })).toHaveAttribute('href', '/');
});

test('a failed search keeps the words and can be sent again', async ({ page }) => {
  await page.goto('/search');
  await page.route('**/api/v1/search?*', (route) => route.abort());
  await field(page).fill('memento');
  const error = page.getByTestId('search-error');
  await expect(error).toContainText(t.search.error);
  await expect(field(page)).toHaveValue('memento');
  await page.unroute('**/api/v1/search?*');
  await error.getByRole('button', { name: t.tonight.retry }).click();
  await expect(searchRow(page, 'Memento')).toBeVisible();
  await expect(error).toHaveCount(0);
});

test('a search row opens "Films like this", and Back returns to the words', async ({ page }) => {
  await page.goto('/search');
  await field(page).fill('dune');
  await expect(searchRow(page, 'Dune')).toBeVisible();
  await page.getByTestId('search-like').click();
  await expect(page).toHaveURL(/\/\?like=Q\d+$/);
  await expect(page.getByTestId('folded-name')).toHaveText('Like Dune (2021)');
  await expect(page.getByTestId('film-card').first()).toBeVisible();
  await page.goBack();
  await expect(field(page)).toHaveValue('dune');
  await expect(searchRow(page, 'Dune')).toBeVisible();
});

test('every title takes at most two lines on a phone, beside its picture and its button', async ({ page }) => {
  // One answer with every film of the fixture.
  await page.route('**/api/v1/search?*', async (route) => {
    const response = await route.fetch();
    const answer = await response.json();
    const [hit] = answer.results;
    await route.fulfill({ response, json: { ...answer, results: readFixture().map(({ id, title }) => ({ ...hit, film: { ...hit.film, id, title } })) } });
  });
  await page.goto('/search');
  await field(page).fill('memento');
  await expect(page.getByTestId('search-film')).toHaveCount(readFixture().length);
  await page.evaluate(() => document.fonts.ready);
  const titles = await page.locator('.film-row-title').evaluateAll((els) =>
    els.map((el) => ({ name: el.textContent!, lines: Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)), whole: el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth })),
  );
  expect(titles.filter((title) => title.lines > 2)).toEqual([]);
  const cut = titles.filter((title) => !title.whole).map((title) => title.name);
  console.log(`Titles cut at two lines: ${cut.length} of ${titles.length}: ${cut.join(' | ')}`);
  // Such a title shows all of its words in the open row.
  const row = searchRow(page, cut[0]!);
  await openRow(row);
  expect(await row.getByRole('heading', { level: 3 }).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
});

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('the results are in the address', async ({ page }) => {
    await page.goto('/list?view=history');
    await page.getByRole('link', { name: t.nav.search, exact: true }).click();
    await field(page).fill('kikis delivery');
    await expect(page).toHaveURL(/\/search\?q=kikis(\+|%20)delivery$/);
    await expect(page.getByTestId('search-film').first()).toContainText("Kiki's Delivery Service");
  });
});
