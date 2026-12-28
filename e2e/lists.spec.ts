import { expect, test } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { faint } from './contrast.ts';
import { expectInHistory, listRow, openRow } from './lists.ts';
import { startProfile } from './profile-helpers.ts';
import { inTheme } from './theme.ts';

const ARRIVAL = { filmId: 'Q20382729', kind: 'watchlist' };

test('the address holds the view, and /history opens History', async ({ page }) => {
  await page.goto('/list');
  const views = page.getByRole('navigation', { name: t.lists.views.label });
  const saved = views.getByRole('link', { name: t.lists.views.saved, exact: true });
  const history = views.getByRole('link', { name: t.lists.views.history, exact: true });
  await expect(saved).toHaveAttribute('aria-current', 'page');
  await history.click();
  await expect(page).toHaveURL(/\/list\?view=history$/);
  await expect(history).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveTitle(t.meta.historyTitle);
  await page.goto('/history');
  await expect(page).toHaveURL(/\/list\?view=history$/);
  await expect(history).toHaveAttribute('aria-current', 'page');
});

test('each empty view says so and offers one way on', async ({ page }) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { ...ARRIVAL, kind: 'not_this' } })).ok()).toBe(true);
  await page.goto('/list');
  await expect(page.getByTestId('watchlist')).toContainText(t.lists.savedEmpty);
  await expect(page.getByTestId('watchlist').getByRole('link', { name: t.lists.toTonight })).toHaveAttribute('href', '/');
  await page.goto('/list?view=history');
  await expect(page.getByTestId('history')).toContainText(t.lists.historyEmpty);
  await expect(page.getByTestId('history').getByRole('link', { name: t.lists.toTaste })).toHaveAttribute('href', '/onboarding');
  // The films sent away stand closed at the end; one shown as usual can go back.
  const sent = listRow(page, 'not-this', 'Arrival');
  await expect(sent).toBeHidden();
  await page.getByText(t.lists.notThisTitle, { exact: true }).click();
  await sent.getByRole('button', { name: t.lists.showAgainLabel('Arrival') }).click();
  await expect(sent.getByTestId('inline-message')).toContainText(t.lists.shownAgain);
  await expect(sent.getByRole('button', { name: t.actions.undo })).toBeFocused();
});

test('the detail ends with "Remove from list", and Undo puts the film back', async ({ page }) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: ARRIVAL })).ok()).toBe(true);
  await page.goto('/list');
  const row = listRow(page, 'watchlist', 'Arrival');
  await expect(row.getByTestId('row-line')).toHaveCount(0);
  await expect(row.locator('.film-row-panel')).toBeHidden();
  await expect(row.getByRole('button', { name: t.lists.remove, exact: true })).toHaveCount(0);
  await openRow(row);
  await expect(row.locator('.feel-scales > li')).toHaveCount(4);
  // A failure keeps the film and can be sent again.
  await page.route('**/api/v1/reactions', (route) => route.abort());
  await row.getByRole('button', { name: t.lists.remove, exact: true }).click();
  await expect(row.getByRole('alert')).toHaveText(t.actions.failed);
  await page.unroute('**/api/v1/reactions');
  await row.getByRole('button', { name: t.actions.tryAgain, exact: true }).click();
  await expect(row.getByTestId('inline-message')).toContainText(t.lists.removed);
  await expect(page.getByTestId('saved-count')).toHaveText(t.lists.count(0));
  const undo = row.getByRole('button', { name: t.actions.undo, exact: true });
  await expect(undo).toBeFocused();
  await undo.click();
  await expect(page.getByTestId('lists-status')).toHaveText(t.actions.undoneOnly);
  await expect(row.locator('.film-row-open')).toBeFocused();
  await page.reload();
  await expect(row).toHaveCount(1);
});

test('a film rated "Not for me" can be saved: it keeps its rating, stands on the list and stays out of the picks', async ({ page }) => {
  await startProfile(page);
  const picks = async () => {
    const res = await page.request.post('/api/v1/recommend', { data: { moodId: 'cozy', k: 5 } });
    expect(res.ok()).toBe(true);
    return ((await res.json()).items as Array<{ film: { id: string; title: string } }>).map((i) => i.film);
  };
  const film = (await picks())[0]!;
  await page.goto(`/search?q=${encodeURIComponent(film.title)}`);
  const found = page.getByTestId('search-film').filter({ has: page.getByText(film.title, { exact: true }) }).first();
  await openRow(found);
  await found.getByRole('radio', { name: t.rating.not_for_me, exact: true }).click();
  await expect(found.getByTestId('inline-message')).toContainText(t.rating.saved(film.title, t.rating.not_for_me));
  await found.locator('[data-action="watchlist"]').click();
  await expect(found.getByTestId('inline-message')).toContainText(t.actions.added(film.title));
  const both = `${t.search.rated.not_for_me} · ${t.search.onList}`;
  await expect(found.getByTestId('row-line')).toHaveText(both);
  await page.reload();
  await expect(found.getByTestId('row-line')).toHaveText(both);

  await page.goto('/list?view=history');
  await expect(listRow(page, 'history', film.title).getByTestId('row-rating')).toHaveText(t.rating.not_for_me);
  await page.goto('/list');
  await expect(listRow(page, 'watchlist', film.title)).toBeVisible();
  expect((await picks()).map((f) => f.id)).not.toContain(film.id);

  // "Seen it" opens the ratings with the present one, and open and close send nothing.
  const sent: string[] = [];
  page.on('request', (r) => r.url().endsWith('/api/v1/reactions') && sent.push(r.method()));
  const row = listRow(page, 'watchlist', film.title);
  const seen = row.getByRole('button', { name: t.lists.seenLabel(film.title) });
  await seen.click();
  await expect(row.getByRole('radio', { name: t.rating.not_for_me, exact: true })).toHaveAttribute('aria-checked', 'true');
  await seen.click();
  await expect(row.getByTestId('rating-choice')).toHaveCount(0);
  await page.reload();
  await expect(row).toBeVisible();
  expect(sent).toEqual([]);
  await expectInHistory(page, { [film.title]: t.rating.not_for_me });
  expect((await picks()).map((f) => f.id)).not.toContain(film.id);
});

test('"Seen it" on a saved film moves it to History without a rating, and Undo brings it back', async ({ page }) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: ARRIVAL })).ok()).toBe(true);
  await page.goto('/list');
  const row = listRow(page, 'watchlist', 'Arrival');
  const seen = row.getByRole('button', { name: t.lists.seenLabel('Arrival') });
  const message = row.getByTestId('inline-message');
  // A mark that is not saved leaves the film as it was, and can be sent again.
  await page.route('**/api/v1/reactions', (route) => route.abort());
  await seen.click();
  await expect(row.getByRole('alert')).toHaveText(t.actions.failed);
  await expect(page.getByTestId('saved-count')).toHaveText(t.lists.count(1));
  await page.unroute('**/api/v1/reactions');
  await row.getByRole('button', { name: t.actions.tryAgain, exact: true }).click();
  await expect(message).toContainText(t.rating.seen);
  await expect(row.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(page.getByTestId('saved-count')).toHaveText(t.lists.count(0));
  await seen.click();
  await expect(message).toContainText(t.lists.moved);
  await expect(seen).toHaveCount(0);
  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(seen).toBeVisible();
  await expect(page.getByTestId('saved-count')).toHaveText(t.lists.count(1));
  await seen.click();
  await expect(message).toContainText(t.rating.seen);
  await page.reload();
  await expect(page.getByTestId('watchlist')).toContainText(t.lists.savedEmpty);

  // History takes it away, and Undo puts the mark back as it was.
  await expectInHistory(page, { Arrival: t.rating.unrated });
  const kept = listRow(page, 'history', 'Arrival');
  await openRow(kept);
  await kept.getByRole('button', { name: t.lists.removeSeen, exact: true }).click();
  await kept.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(kept.getByTestId('row-rating')).toHaveText(t.rating.unrated);
  await expectInHistory(page, { Arrival: t.rating.unrated });
});

test('two films of one title tell apart in History by the year', async ({ page }) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { ...ARRIVAL, kind: 'love' } })).ok()).toBe(true);
  await page.route('**/api/v1/profile/lists', async (route) => {
    const response = await route.fetch();
    const lists = await response.json();
    const [first] = lists.history;
    await route.fulfill({ response, json: { ...lists, history: [2018, 2021].map((year) => ({ ...first, film: { ...first.film, id: `Q${year}`, title: 'The Guilty', year } })) } });
  });
  await page.goto('/list?view=history');
  await expect(page.getByTestId('history').getByRole('heading', { level: 3 })).toHaveText(['The Guilty · 2018', 'The Guilty · 2021']);
});

test('the Undo of a save keeps "Loved it" on the film', async ({ page }) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { ...ARRIVAL, kind: 'love' } })).ok()).toBe(true);
  await page.goto('/search?q=arrival');
  const row = page.getByTestId('search-film').filter({ has: page.getByText('Arrival', { exact: true }) }).first();
  await row.locator('[data-action="watchlist"]').click();
  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(page.getByTestId('lists-status')).toHaveText(t.actions.undoneOnly);
  await expect(row.getByTestId('row-line')).toHaveText(t.search.rated.loved);
  await page.goto('/list?view=history');
  await expect(listRow(page, 'history', 'Arrival').getByTestId('row-rating')).toHaveText(t.rating.loved);
  await page.goto('/list');
  await expect(page.getByTestId('watchlist')).toContainText(t.lists.savedEmpty);
});

test('the saved films sort by the chosen order', async ({ page }) => {
  await startProfile(page);
  for (const filmId of ['Q20382729', 'Q190525', 'Q190908']) expect((await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'watchlist' } })).ok()).toBe(true);
  await page.goto('/list');
  const titles = page.getByTestId('watchlist').getByRole('heading', { level: 3 });
  await expect(titles).toHaveCount(3);
  const newest = await titles.allTextContents();
  const order = page.getByRole('combobox', { name: t.lists.orderLabel });
  await order.selectOption(t.lists.orders.oldest);
  await expect(titles).toHaveText([...newest].reverse());
  await order.selectOption(t.lists.orders.title);
  await expect(titles).toHaveText([...newest].sort((a, b) => a.localeCompare(b, 'en')));
});

test('the title and the views stand in the middle on a wide window, and at the start on a narrower one', async ({ page }) => {
  await page.goto('/list');
  const views = page.getByRole('navigation', { name: t.lists.views.label });
  const align = () => page.locator('#list-title').evaluate((el) => getComputedStyle(el).textAlign);
  const off = async () => {
    const [box, screen] = [(await views.boundingBox())!, (await page.locator('.library').boundingBox())!];
    return Math.round(Math.abs(box.x + box.width / 2 - screen.x - screen.width / 2));
  };
  await page.setViewportSize({ width: 1290, height: 800 });
  expect([await align(), await off()]).toEqual(['center', 0]);
  expect((await views.boundingBox())!.width).toBe(420);
  await page.setViewportSize({ width: 999, height: 800 });
  expect(await align()).toBe('start');
  expect(await off()).toBeGreaterThan(100);
});

for (const width of [390, 320]) {
  test(`a History row is compact on a ${width} px phone and opens in place`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    // A long title keeps two lines.
    const long = 'The Lord of the Rings: The Fellowship of the Ring';
    const marks = { Arrival: t.rating.loved, Memento: t.rating.not_for_me };
    await startProfile(page);
    await page.request.post('/api/v1/reactions', { data: { filmId: 'Q20382729', kind: 'love' } });
    await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190525', kind: 'dislike' } });
    expect((await page.request.put('/api/v1/series/watch', { data: { seriesId: 'Q1079', seasonsSeen: 2, rating: 9 } })).ok()).toBe(true);
    await page.route('**/api/v1/profile/lists', async (route) => {
      const response = await route.fetch();
      const lists = await response.json();
      const [first, ...rest] = lists.history;
      await route.fulfill({ response, json: { ...lists, history: [first, { ...first, film: { ...first.film, id: 'Q1', title: long } }, ...rest] } });
    });
    await expectInHistory(page, marks);
    const rows = page.getByTestId('history').locator('.film-row');
    await expect(rows).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready);
    const heights = await rows.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height * 10) / 10));
    console.log(`History rows at ${width} px: ${heights.join(', ')} px`);
    for (const height of heights) expect(height).toBeLessThanOrEqual(88);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    const row = listRow(page, 'history', 'Arrival');
    await openRow(row);
    await expect(row.getByRole('radio', { name: t.rating.loved, exact: true })).toHaveAttribute('aria-checked', 'true');
    await row.getByRole('button', { name: t.lists.removeRating, exact: true }).click();
    await expect(row.getByTestId('inline-message')).toContainText(t.lists.removed);
    await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
    await expect(row.getByTestId('row-rating')).toHaveText(t.rating.loved);
  });
}

test('a saved film stands on its scene, and the scene has its height before its picture', async ({ page }) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: ARRIVAL })).ok()).toBe(true);
  for (const [width, height] of [[390, 216], [1440, 275]] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/list');
    const scene = listRow(page, 'watchlist', 'Arrival').locator('.scene-row');
    await expect(scene).toBeVisible();
    expect((await scene.boundingBox())!.height).toBe(height);
    await expect(scene.locator('img')).toHaveJSProperty('complete', true);
    expect((await scene.boundingBox())!.height).toBe(height);
    const seen = (await scene.getByRole('button', { name: t.lists.seenLabel('Arrival') }).boundingBox())!;
    const box = (await scene.boundingBox())!;
    expect([box.x + box.width - seen.x - seen.width, box.y + box.height - seen.y - seen.height]).toEqual([15, 15]);
  }
});

for (const width of [390, 360, 320]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(colorScheme, () => {
      inTheme(colorScheme);
      test(`a long title and a long reason stay on the shade and clear of "Seen it" at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        // The contrast is read without the text; a colour that fades out would still be there.
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await startProfile(page);
        expect((await page.request.post('/api/v1/reactions', { data: ARRIVAL })).ok()).toBe(true);
        const title = 'The Assassination of Jesse James by the Coward Robert Ford';
        await page.route('**/api/v1/profile/lists', async (route) => {
          const response = await route.fetch();
          const lists = await response.json();
          const [first] = lists.watchlist;
          await route.fulfill({ response, json: { ...lists, watchlist: [{ ...first, why: 'Because you loved Interstellar and like slow, thoughtful films with a complex plot', film: { ...first.film, title } }] } });
        });
        await page.goto('/list');
        const row = listRow(page, 'watchlist', title);
        const scene = row.locator('.scene-row');
        await expect(scene.locator('img')).toHaveJSProperty('complete', true);
        await page.evaluate(() => document.fonts.ready);
        expect(await faint(page, '.scene-row')).toEqual([]);
        const seen = (await scene.getByRole('button', { name: t.lists.seenLabel(title) }).boundingBox())!;
        const covered = await scene.locator('.scene-text').evaluate((el, button) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return [...range.getClientRects()].filter((r) => r.width > 1 && r.right > button.x && r.bottom > button.y && !(r.left <= el.getBoundingClientRect().left && r.right >= el.getBoundingClientRect().right)).length;
        }, seen);
        expect(covered).toBe(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      });
    });
  }
}
