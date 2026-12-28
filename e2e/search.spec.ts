import { expect, test, type Page } from '@playwright/test';
import { readFixture } from '../src/db/load-fixture.ts';
import { t } from '../src/i18n/index.ts';
import { openRow, searchRow } from './lists.ts';
import { settled } from './paint.ts';
import { startProfile } from './profile-helpers.ts';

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

test('a title typed with its year is the film itself, not the closest one', async ({ page }) => {
  await page.goto('/search');
  await field(page).fill('Memento (2000)');
  await expect(page.getByTestId('search-film').first()).toContainText('Memento');
  await expect(page.getByTestId('search-closest')).toHaveCount(0);
  // No film of that title is from this year: the closest titles, as for any other miss.
  await field(page).fill('Memento (1987)');
  await expect(page.getByTestId('search-closest')).toHaveText(t.search.closest);
  await expect(searchRow(page, 'Memento')).toBeVisible();
});

test('Escape closes an open film and goes back to its row', async ({ page }) => {
  await page.goto('/search?q=memento');
  const memento = searchRow(page, 'Memento');
  const opener = memento.locator('.film-row-open');
  await opener.press('Enter');
  const inside = memento.getByRole('radio').first();
  await inside.focus();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await expect(opener).toHaveAttribute('aria-expanded', 'false');
  await expect(memento.getByRole('radio')).toHaveCount(0);
  // It only closes: on a closed row the key does nothing.
  await page.keyboard.press('Escape');
  await expect(opener).toHaveAttribute('aria-expanded', 'false');
});

test('Find with nothing, spaces or one letter says what the field needs', async ({ page }) => {
  await page.goto('/search');
  const line = page.getByTestId('search-scope');
  for (const text of ['', '   ', 'm']) {
    await field(page).fill(text);
    await expect(line).toHaveText(t.search.help);
    await page.getByRole('button', { name: t.search.submit, exact: true }).click();
    await expect(line).toHaveText(t.search.short);
    await expect(field(page)).toBeFocused();
  }
  await field(page).fill('memento');
  await expect(line).toHaveText(t.search.help);
  await expect(searchRow(page, 'Memento')).toBeVisible();
});

test('the start offers the recent searches and the films this profile loved', async ({ page }) => {
  await page.goto('/search?q=memento');
  await expect(searchRow(page, 'Memento')).toBeVisible();
  await startProfile(page);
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

test('Undo of a new rating puts back the list mark and the old rating under it', async ({ page }) => {
  const film = 'Q190525';
  const stored = async () => {
    const lists = await (await page.request.get('/api/v1/profile/lists')).json();
    return lists.watchlist.some((row: { film: { id: string } }) => row.film.id === film) as boolean;
  };
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: film, kind: 'love' } })).ok()).toBe(true);
  await page.goto('/search?q=memento');
  const row = searchRow(page, 'Memento');
  const line = row.getByTestId('row-line');
  const list = row.locator('[data-action="watchlist"]');
  await expect(line).toContainText(t.search.rated.loved);
  await list.click();
  const both = `${t.search.rated.loved} · ${t.search.onList}`;
  await expect(line).toHaveText(both);
  await expect.poll(stored).toBe(true);

  await openRow(row);
  await row.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(line).toHaveText(t.search.rated.ok);
  await expect(message(page)).toContainText(t.rating.saved('Memento', t.rating.ok));
  expect(await stored()).toBe(false);

  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(page.getByTestId('lists-status')).toHaveText(t.actions.undoneOnly);
  await expect(line).toHaveText(both);
  await expect(list).toHaveText(t.actions.onList);
  expect(await stored()).toBe(true);
  // A cleared rating leaves the list mark, and its Undo puts the rating back under it.
  await row.getByRole('radio', { name: t.rating.loved, exact: true }).click();
  await expect(line).toHaveText(t.search.onList);
  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(line).toHaveText(both);
  await expect(page.getByTestId('lists-status')).toHaveText(t.actions.undoneOnly);
  await page.reload();
  await expect(line).toHaveText(both);
  await list.click();
  await expect(line).toHaveText(t.search.rated.loved);
});

test('Undo of the first rating of a film leaves it with no rating and off the list', async ({ page }) => {
  await page.goto('/search?q=memento');
  const row = searchRow(page, 'Memento');
  await openRow(row);
  await row.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(message(page)).toContainText(t.rating.saved('Memento', t.rating.ok));
  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(row.locator('[data-action="watchlist"]')).toHaveText(t.actions.watchlist);
  await expect(row).not.toContainText(t.search.rated.ok);
  await page.reload();
  await expect(row.locator('[data-action="watchlist"]')).toHaveText(t.actions.watchlist);
  await expect(row).not.toContainText(t.search.rated.ok);
});

test('Undo of a rating puts a film without an old rating back on the list', async ({ page }) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190525', kind: 'watchlist' } })).ok()).toBe(true);
  const saved = async () => (await (await page.request.get('/api/v1/profile/lists')).json()).watchlist.map((entry: { at: string }) => entry.at) as string[];
  const before = await saved();
  expect(before).toHaveLength(1);
  await page.goto('/search?q=memento');
  const row = searchRow(page, 'Memento');
  const line = row.getByTestId('row-line');
  await expect(line).toHaveText(t.search.onList);
  await openRow(row);
  await row.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(line).toContainText(t.search.rated.ok);
  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(page.getByTestId('lists-status')).toHaveText(t.actions.undoneOnly);
  await expect(line).toHaveText(t.search.onList);
  // The same mark is back, not a new one: it keeps its date, and the line of the card it came from.
  expect(await saved()).toEqual(before);
  await page.reload();
  await expect(line).toHaveText(t.search.onList);
});

test('a rating chosen while Undo puts the list mark back stays on the row', async ({ page }) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190525', kind: 'watchlist' } })).ok()).toBe(true);
  await page.goto('/search?q=memento');
  const row = searchRow(page, 'Memento');
  const line = row.getByTestId('row-line');
  await openRow(row);
  await row.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(message(page)).toContainText(t.rating.saved('Memento', t.rating.ok));

  let endUndo!: () => void;
  let endRating!: () => void;
  const holds = { DELETE: new Promise<void>((r) => (endUndo = r)), POST: new Promise<void>((r) => (endRating = r)) };
  const sent: string[] = [];
  await page.route('**/api/v1/reactions', async (route) => {
    const method = route.request().method() as keyof typeof holds;
    sent.push(method);
    await holds[method];
    await route.continue();
  });
  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect.poll(() => sent).toEqual(['DELETE']);
  await row.getByRole('radio', { name: t.rating.loved, exact: true }).click();
  await expect(line).toContainText(t.search.rated.loved);
  endUndo();
  // The save of the new rating starts when the Undo has ended.
  await expect.poll(() => sent).toEqual(['DELETE', 'POST']);
  await settled(page);
  await expect(line).toContainText(t.search.rated.loved);
  endRating();
  await expect(message(page)).toContainText(t.rating.saved('Memento', t.rating.loved));
  await expect(line).toContainText(t.search.rated.loved);
});

test('a film keeps its waiting rating through a new search, and the marks are saved in the order of the taps', async ({ page }) => {
  await startProfile(page);
  await page.goto('/search?q=villeneuve');
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/v1/reactions', async (route) => {
    await held;
    await route.continue();
  });
  for (const title of ['Dune', 'Arrival']) {
    await openRow(searchRow(page, title));
    await searchRow(page, title).getByRole('radio', { name: t.rating.loved, exact: true }).click();
  }
  await field(page).fill('arrival');
  const row = searchRow(page, 'Arrival');
  await expect(searchRow(page, 'Dune')).toHaveCount(0);
  await expect(row.getByTestId('row-line')).toContainText(t.search.rated.loved);
  await row.locator('[data-action="watchlist"]').click();
  const saved = page.waitForResponse((r) => r.request().postDataJSON()?.kind === 'watchlist');
  answer();
  expect((await saved).ok()).toBe(true);
  const both = `${t.search.rated.loved} · ${t.search.onList}`;
  await expect(row.getByTestId('row-line')).toContainText(both);
  await page.reload();
  await expect(row.getByTestId('row-line')).toContainText(both);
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

test('every title is whole on a phone, beside its picture and its button', async ({ page }) => {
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
  const cut = await page.locator('.film-row-title').evaluateAll((els) =>
    els.filter((el) => getComputedStyle(el).overflow !== 'visible' || el.scrollWidth > el.clientWidth).map((el) => el.textContent),
  );
  expect(cut).toEqual([]);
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

  test('the title, the field and its note stand in the middle over the results', async ({ page }) => {
    await page.goto('/search?q=the');
    const middle = async (selector: string) => {
      const box = (await page.locator(selector).first().boundingBox())!;
      return Math.round(box.x + box.width / 2);
    };
    const results = await middle('.film-rows');
    for (const part of ['.hero', 'form[role="search"]']) {
      expect(Math.abs((await middle(part)) - results), part).toBeLessThanOrEqual(1);
      await expect(page.locator(part)).toHaveCSS('text-align', 'center');
    }
    await expect(field(page)).toHaveCSS('text-align', 'start');
  });
});
