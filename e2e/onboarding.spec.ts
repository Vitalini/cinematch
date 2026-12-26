import { readFixture } from '../src/db/load-fixture.ts';
import { t } from '../src/i18n/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { choosePack, openSearch, openTaste, packProgress, ratingOf, showAllFilms, tasteRows } from './taste.ts';
import { startProfile } from './profile-helpers.ts';

test('an un-mark made through "Edit" is kept at once, even under ten marks', async ({ page }) => {
  await startProfile(page);
  const errors: string[] = [];
  page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())));
  page.on('pageerror', (e) => errors.push(e.message));
  const rows = await openTaste(page);
  await showAllFilms(page);
  const fixture = readFixture();
  const ids = await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-film-id')));
  const groups = ids.flatMap((id) => {
    const film = fixture.find((f) => f.id === id);
    expect(film).toBeDefined();
    return film!.series_qid ? [film!.series_qid] : [];
  });
  expect(new Set(groups).size).toBe(groups.length);
  for (let i = 0; i < 10; i++) await rows.nth(i).getByRole('radio', { name: i < 3 ? t.rating.loved : t.rating.ok, exact: true }).click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByTestId('request-change').click();
  await expect(page.getByText(t.tonight.tasteNote(3))).toBeVisible();
  // A client render of Tonight adds no script tag (development React logs an error for one).
  await expect(page.locator('.taste-note script')).toHaveCount(0);

  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  const first = rows.nth(0);
  const title = (await first.getByRole('heading').textContent())!;
  const love = first.getByRole('radio', { name: t.rating.loved, exact: true });
  await expect(love).toHaveAttribute('aria-checked', 'true');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'DELETE');
  await love.click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByTestId('progress')).toHaveText(`9 ${t.onboarding.total(9)}`);
  await expect(page.getByTestId('onboarding-continue')).toBeEnabled();

  await page.reload();
  const row = rows.filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(row.getByRole('radio', { name: t.rating.loved, exact: true })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('progress')).toHaveText(`9 ${t.onboarding.total(9)}`);
  expect(errors).toEqual([]);
});

test('a mark made again while its un-mark is still being saved is kept by "Show my picks"', async ({ page }) => {
  const rows = await openTaste(page);
  await showAllFilms(page);
  for (let i = 0; i < 11; i++) await rows.nth(i).getByRole('radio', { name: i < 3 ? t.rating.loved : t.rating.ok, exact: true }).click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByTestId('request-change').click();
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  const first = rows.nth(0);
  const title = (await first.getByRole('heading').textContent())!;
  const love = first.getByRole('radio', { name: t.rating.loved, exact: true });
  await expect(love).toHaveAttribute('aria-checked', 'true');
  // Hold the clear request to prove that navigation waits for the queued re-rating.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/reactions', async (route) => {
    if (route.request().method() === 'DELETE') await held;
    await route.continue();
  });
  const clearing = page.waitForRequest((r) => r.url().endsWith('/api/v1/reactions') && r.method() === 'DELETE');
  await love.click();
  await clearing;
  await love.click();
  await expect(love).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('onboarding-continue').click();
  setTimeout(release, 500);
  await expect(page).toHaveURL(/\/$/);

  await page.unroute('**/api/v1/reactions');
  await page.goto('/onboarding');
  const row = rows.filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(row.getByRole('radio', { name: t.rating.loved, exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('"Show my picks" stays on the page when the rating it waits for is not saved', async ({ page }) => {
  await startProfile(page);
  const rows = await openTaste(page);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/reactions', async (route) => {
    await held;
    await route.abort();
  });
  await ratingOf(rows.nth(0), t.rating.loved).click();
  await page.getByTestId('onboarding-continue').click();
  release();
  await expect(rows.nth(0).getByTestId('inline-message')).toContainText(t.actions.failed);
  await expect(page.getByTestId('onboarding-continue')).toBeEnabled();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);
});

test('a rating made while "Show my picks" waits also keeps the page when it is not saved', async ({ page }) => {
  await startProfile(page);
  const rows = await openTaste(page);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let sent = 0;
  await page.route('**/api/v1/reactions', async (route) => {
    if (++sent > 1) return route.abort();
    await held;
    await route.continue();
  });
  await ratingOf(rows.nth(0), t.rating.loved).click();
  await page.getByTestId('onboarding-continue').click();
  await ratingOf(rows.nth(1), t.rating.ok).click();
  release();
  await expect(rows.nth(1).getByTestId('inline-message')).toContainText(t.actions.failed);
  await expect(page.getByTestId('onboarding-continue')).toHaveText(t.onboarding.continue);
  await expect(page).toHaveURL(/\/onboarding$/);
});

test('a failed save of a film that left the page with its pack is named over the films, and can be sent again', async ({ page }) => {
  await startProfile(page);
  const rows = await openTaste(page);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/reactions', async (route) => {
    await held;
    await route.abort();
  });
  const id = (await rows.nth(0).getAttribute('data-film-id'))!;
  const title = (await rows.nth(0).getByRole('heading').textContent())!;
  await ratingOf(rows.nth(0), t.rating.loved).click();
  for (const pack of ['drama', 'animation', 'horror', 'comedy']) {
    await choosePack(page, pack);
    await expect(page.locator('.taste-rows')).toHaveAttribute('aria-busy', 'false');
    if ((await page.locator(`[data-film-id="${id}"]`).count()) === 0) break;
  }
  await expect(page.locator(`[data-film-id="${id}"]`)).toHaveCount(0);
  release();
  const message = page.getByTestId('inline-message');
  await expect(message).toHaveText(`${t.onboarding.unsaved(title, t.actions.failed)}${t.actions.tryAgain}`);
  await expect(page.getByTestId('progress')).toHaveText(`0 ${t.onboarding.total(0)}`);
  await page.unroute('**/api/v1/reactions');
  await message.getByRole('button', { name: t.actions.tryAgain }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.getByTestId('progress')).toHaveText(`1 ${t.onboarding.total(1)}`);
  await expect(message).toHaveCount(0);
});

test('ratings of a row count at once, and the chosen part takes its rating back', async ({ page }) => {
  const rows = await openTaste(page);
  for (let i = 0; i < 6; i++) await ratingOf(rows.nth(i), i < 3 ? t.rating.loved : t.rating.ok).click();
  await expect(page.getByTestId('progress')).toHaveText(`6 ${t.onboarding.total(6)}`);
  await expect(packProgress(page)).toHaveText([t.onboarding.rated(6, 10), t.onboarding.loved(3, 10)]);
  await ratingOf(rows.nth(0), t.rating.loved).click();
  await expect(rows.nth(0).locator('[aria-checked="true"]')).toHaveCount(0);
  await expect(packProgress(page)).toHaveText([t.onboarding.rated(5, 10), t.onboarding.loved(2, 10)]);
});

test('ten ratings in a row, with a badge at the tenth, move no row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const rows = await openTaste(page);
  await choosePack(page, 'drama');
  await expect(page.locator('.taste-rows')).toHaveAttribute('aria-busy', 'false');
  await page.getByTestId('show-more').click();
  await page.evaluate(() => document.fonts.ready);
  const places = () => rows.evaluateAll((els) => els.map((el) => { const b = el.getBoundingClientRect(); return [b.top + scrollY, b.height]; }));
  const before = await places();
  expect(before.length).toBeGreaterThanOrEqual(10);
  const drift = async () => Math.max(...(await places()).flatMap((now, i) => now.map((v, k) => Math.abs(v - before[i]![k]!))));
  for (let i = 0; i < 10; i++) {
    await ratingOf(rows.nth(i), i % 2 ? t.rating.not_for_me : t.rating.loved).click();
    expect(await drift(), `after rating ${i + 1}`).toBeLessThanOrEqual(1);
  }
  await expect(page.getByTestId('badge-won')).toBeVisible();
  expect(await drift(), 'after the badge').toBeLessThanOrEqual(1);
});

test('a failed save shows its message in the row and leaves the other rows alone', async ({ page }) => {
  await startProfile(page);
  const rows = await openTaste(page);
  await ratingOf(rows.nth(1), t.rating.ok).click();
  await expect(page.getByTestId('progress')).toHaveText(`1 ${t.onboarding.total(1)}`);
  await page.route('**/api/v1/reactions', (route) => route.abort());
  await ratingOf(rows.nth(0), t.rating.loved).click();
  const message = rows.nth(0).getByTestId('inline-message');
  await expect(message).toContainText(t.actions.failed);
  await expect(page.getByTestId('inline-message')).toHaveCount(1);
  await expect(ratingOf(rows.nth(0), t.rating.loved)).toHaveAttribute('aria-checked', 'false');
  await expect(ratingOf(rows.nth(1), t.rating.ok)).toHaveAttribute('aria-checked', 'true');
  await page.unroute('**/api/v1/reactions');
  await message.getByRole('button', { name: t.actions.tryAgain }).click();
  await expect(ratingOf(rows.nth(0), t.rating.loved)).toHaveAttribute('aria-checked', 'true');
  await expect(message).toHaveCount(0);
  await expect(page.getByTestId('progress')).toHaveText(`2 ${t.onboarding.total(2)}`);
});

test('a film found by search is the first row with its rating in focus, and Undo takes the rating back', async ({ page }) => {
  const rows = await openTaste(page);
  await openSearch(page);
  const panel = page.getByRole('group', { name: t.onboarding.searchOpen, exact: true });
  const field = panel.getByRole('searchbox', { name: t.onboarding.searchLabel, exact: true });
  await expect(field).toBeFocused();
  await field.fill('Memento');
  await page.getByRole('button', { name: t.onboarding.searchFind, exact: true }).click();
  await page.getByRole('button', { name: t.onboarding.searchAddLabel('Memento'), exact: true }).click();
  await expect(rows.first().getByRole('heading')).toHaveText('Memento');
  await expect(rows).toHaveCount(7);
  await expect(page.getByTestId('film-search-added')).toBeVisible();
  const loved = ratingOf(rows.first(), t.rating.loved);
  await expect(loved).toBeFocused();
  await loved.click();
  await expect(page.getByTestId('progress')).toHaveText(`1 ${t.onboarding.total(1)}`);
  await rows.first().getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(loved).toHaveAttribute('aria-checked', 'false');
  await expect(loved).toBeFocused();
  await expect(page.getByTestId('progress')).toHaveText(`0 ${t.onboarding.total(0)}`);
  await page.getByTestId('film-search-undo').click();
  await expect(rows).toHaveCount(6);
});

test('"Show my picks" asks for the picks only after the last save', async ({ page }) => {
  await startProfile(page);
  await openTaste(page);
  await page.getByRole('link', { name: t.nav.tonight, exact: true }).click();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  await page.getByRole('link', { name: t.nav.taste, exact: true }).click();
  const order: string[] = [];
  await page.route('**/api/v1/reactions', async (route) => {
    await new Promise((r) => setTimeout(r, 600));
    const response = await route.fetch();
    order.push('saved');
    await route.fulfill({ response });
  });
  page.on('request', (r) => void (r.url().endsWith('/api/v1/recommend') && order.push('asked')));
  await ratingOf(tasteRows(page).first(), t.rating.loved).click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  expect(order).toEqual(['saved', 'asked']);
});

test('the same request after new ratings says how many of its picks they changed, and the next set does not', async ({ page }) => {
  const answers: Array<{ requestId: string | null; ids: string[] }> = [];
  let compared = 0;
  page.on('response', async (r) => {
    if (r.url().endsWith('/api/v1/recommend/changed')) compared++;
    if (!r.url().endsWith('/api/v1/recommend')) return;
    const body = await r.json();
    answers.push({ requestId: body.requestId, ids: body.items.map((i: { film: { id: string } }) => i.film.id) });
  });
  const line = page.getByTestId('ratings-line');
  await openTaste(page);
  await page.getByRole('link', { name: t.nav.tonight, exact: true }).click();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  await expect(line).toBeEmpty();

  // A film rated and cleared again leaves nothing to say.
  await page.getByRole('link', { name: t.nav.taste, exact: true }).click();
  const rows = tasteRows(page);
  const loved = (n: number) => ratingOf(rows.nth(n), t.rating.loved);
  await loved(0).click();
  await expect(page.getByTestId('progress')).toHaveText(`1 ${t.onboarding.total(1)}`);
  await loved(0).click();
  await expect(page.getByTestId('progress')).toHaveText(`0 ${t.onboarding.total(0)}`);
  await page.getByRole('link', { name: t.nav.tonight, exact: true }).click();
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  await expect.poll(() => answers.length).toBe(2);
  await expect(line).toBeEmpty();
  expect(compared).toBe(0);

  // The comparison is held back: the cards do not wait for it, and its line moves none of them.
  await page.getByRole('link', { name: t.nav.taste, exact: true }).click();
  for (let i = 0; i < 3; i++) await loved(i).click();
  await expect(page.getByTestId('progress')).toHaveText(`3 ${t.onboarding.total(3)}`);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/recommend/changed', async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole('link', { name: t.nav.tonight, exact: true }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards).toHaveCount(5);
  await expect(line).toBeEmpty();
  await page.evaluate(() => document.fonts.ready);
  const top = () => cards.first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const before = await top();
  release();
  await expect.poll(() => answers.length).toBe(3);
  // The same request without the ratings is the set of the visit before them.
  const [, without, now] = answers;
  const changed = now!.ids.filter((id) => !without!.ids.includes(id)).length;
  expect(changed).toBeGreaterThan(0);
  await expect(line).toHaveText(t.tonight.changedByRatings(changed, 5));
  expect(await top()).toBe(before);
  expect(compared).toBe(1);

  await page.getByRole('button', { name: t.tonight.more, exact: true }).click();
  await expect.poll(() => answers.length).toBe(4);
  await expect(line).toBeEmpty();
  expect(compared).toBe(1);
});

test('"Show my picks" with no rating and no answer keeps the mood of this visit', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Adrenaline/ }).click();
  const titles = page.getByTestId('film-card').locator('h3');
  await expect(titles).toHaveCount(5);
  const before = await titles.allTextContents();
  await page.getByRole('link', { name: t.nav.taste, exact: true }).click();
  await page.getByTestId('about-skip').click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('folded-name')).toHaveText(t.moods.adrenaline.label);
  await expect.poll(() => titles.allTextContents()).toEqual(before);
});

const showMyPicks = async (page: Page) => {
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);
};

test('"Show my picks" after three ratings shows five films from them, and only a later set is compared', async ({ page }) => {
  let compared = 0;
  page.on('request', (r) => void (r.url().endsWith('/api/v1/recommend/changed') && compared++));
  const line = page.getByTestId('ratings-line');
  const cards = page.getByTestId('film-card');
  const titles = () => cards.locator('h3').allTextContents();
  const rows = await openTaste(page);
  for (let i = 0; i < 3; i++) await ratingOf(rows.nth(i), t.rating.loved).click();
  await showMyPicks(page);
  await expect(cards).toHaveCount(5);
  await expect(page.getByTestId('folded-name')).toHaveText(t.tonight.fromTaste);
  await expect(page.getByRole('heading', { name: t.tonight.tasteTitle(5) })).toBeAttached();
  await expect(line).toBeEmpty();
  await expect(line).not.toHaveAttribute('data-waiting');
  expect(compared).toBe(0);
  const first = await titles();

  // The same list with no rating in between: nothing to say.
  await page.getByRole('link', { name: t.nav.taste, exact: true }).click();
  await showMyPicks(page);
  await expect(cards).toHaveCount(5);
  await expect.poll(titles).toEqual(first);
  await expect(line).toBeEmpty();
  expect(compared).toBe(0);

  // The same list after two of its films are rated, which also ends an earlier request for a mood.
  await page.getByTestId('request-change').click();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('folded-name')).toHaveText(t.moods.cozy.label);
  await expect(cards).toHaveCount(5);
  await page.getByRole('link', { name: t.nav.taste, exact: true }).click();
  await showAllFilms(page);
  const mine = (await rows.getByRole('heading').allTextContents()).filter((title) => first.includes(title)).slice(0, 2);
  expect(mine).toHaveLength(2);
  for (const title of mine) await ratingOf(rows.filter({ has: page.getByRole('heading', { name: title, exact: true }) }), t.rating.loved).click();
  await showMyPicks(page);
  await expect(page.getByTestId('folded-name')).toHaveText(t.tonight.fromTaste);
  await expect(line).not.toBeEmpty();
  expect(compared).toBe(1);
  const now = await titles();
  const changed = now.filter((title) => !first.includes(title)).length;
  expect(changed).toBeGreaterThanOrEqual(2);
  await expect(line).toHaveText(t.tonight.changedByRatings(changed, 5));
});

test('"Show my picks" gives picks after answers alone, and the moods after nothing', async ({ page }) => {
  await openTaste(page);
  await showMyPicks(page);
  await expect(page.locator('.mood').first()).toBeVisible();
  await expect(page.getByTestId('folded-request')).toHaveCount(0);

  await page.goto('/onboarding?about=edit');
  await page.getByTestId('about-loved').locator('[data-value="comedy"]').click();
  await page.getByTestId('about-continue').click();
  await expect(page.getByTestId('about-step')).toHaveCount(0);
  await page.goto('/onboarding');
  await expect(tasteRows(page)).toHaveCount(6);
  await showMyPicks(page);
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  await expect(page.getByTestId('folded-name')).toHaveText(t.tonight.fromTaste);
});

test('the Taste search takes a title with its year, and says what it needs when it has too little', async ({ page }) => {
  await openTaste(page);
  await openSearch(page);
  const field = page.getByRole('searchbox', { name: t.onboarding.searchLabel, exact: true });
  const short = page.getByTestId('film-search-short');
  for (const text of ['', '  ', 'm']) {
    await field.fill(text);
    await expect(short).toHaveCount(0);
    await page.getByRole('button', { name: t.onboarding.searchFind, exact: true }).click();
    await expect(short).toHaveText(t.search.short);
    await expect(field).toBeFocused();
  }
  await field.fill('Memento (2000)');
  await expect(short).toHaveCount(0);
  await expect(page.getByRole('button', { name: t.onboarding.searchAddLabel('Memento'), exact: true })).toBeVisible();
  await expect(page.getByTestId('film-search-closest')).toHaveCount(0);
});
