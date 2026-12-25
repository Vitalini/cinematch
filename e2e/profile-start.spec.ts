import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { EMPTY_ABOUT } from '../src/server/about-answers.ts';
import { listRow, openRow, searchRow } from './lists.ts';
import { askMood, pickCards } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openTaste, ratingOf, tasteRows } from './taste.ts';

const SESSION = '**/api/v1/session';
const MEMENTO = 'Q190525';

const profileCount = async (page: Page) => ((await (await page.request.get('/api/admin/profiles')).json()) as { profiles: unknown[] }).profiles.length;
const deviceCookie = async (context: BrowserContext) => (await context.cookies()).find((c) => c.name === 'cm_device')?.value;
const savedTitles = async (page: Page) => ((await (await page.request.get('/api/v1/profile/lists')).json()) as { watchlist: { film: { title: string } }[] }).watchlist.map((e) => e.film.title);
const addButton = (page: Page, title: string) => searchRow(page, title).locator('[data-action="watchlist"]');
const message = (page: Page) => page.getByTestId('inline-message');

/** Deletes the profile on "Your data", past the confirmation. */
async function confirmReset(page: Page) {
  const reset = page.getByTestId('reset');
  await reset.getByRole('button', { name: t.reset.action }).click();
  await reset.getByRole('alertdialog').getByRole('button', { name: t.reset.action }).click();
}

/** Counts the starts the pages of a browser ask for. */
function countStarts(context: BrowserContext) {
  const starts = { asked: 0 };
  context.on('request', (r) => void (r.url().endsWith('/api/v1/session') && starts.asked++));
  return starts;
}

async function openSearch(page: Page, title: string) {
  await page.goto(`/search?q=${encodeURIComponent(title)}`);
  await expect(addButton(page, title)).toBeVisible();
}

test('looking around starts no profile and sets no cookie; the first mark starts one, and it stays', async ({ page, context }) => {
  const before = await profileCount(page);
  const starts = countStarts(context);
  for (const path of ['/you', '/list', '/search?q=memento', '/new-releases', '/']) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  await askMood(page);
  expect(await deviceCookie(context)).toBeUndefined();
  expect(starts.asked).toBe(0);
  expect(await profileCount(page)).toBe(before);

  // The picks of a browser without a profile have no request to name, and a mark on them still saves.
  const card = pickCards(page).first();
  const title = (await card.locator('h3').textContent())!;
  await card.getByRole('button', { name: t.actions.watchlist }).click();
  await expect.poll(() => savedTitles(page)).toEqual([title]);
  const cookie = await deviceCookie(context);
  expect(cookie).toBeTruthy();
  await page.goto('/list');
  await expect(listRow(page, 'watchlist', title)).toBeVisible();
  expect(await deviceCookie(context)).toBe(cookie);
  expect(await profileCount(page)).toBe(before + 1);
  expect(starts.asked).toBe(1);
});

test('eight first saves at once give one profile with all eight films', async ({ page, context }) => {
  const before = await profileCount(page);
  const starts = countStarts(context);
  await page.goto('/search?q=the');
  const buttons = page.locator('[data-testid="search-film"] [data-action="watchlist"]');
  await expect.poll(() => buttons.count()).toBeGreaterThanOrEqual(8);
  await buttons.evaluateAll((all) => all.slice(0, 8).forEach((b) => (b as HTMLButtonElement).click()));
  await expect.poll(async () => (await savedTitles(page)).length).toBe(8);
  expect(await profileCount(page)).toBe(before + 1);
  expect(starts.asked).toBe(1);
});

test('two tabs that save first at the same moment share one profile', async ({ page, context }) => {
  const before = await profileCount(page);
  const other = await context.newPage();
  await openSearch(page, 'Memento');
  await openSearch(other, 'Amélie');
  await Promise.all([page, other].map((p) => p.locator('[data-action="watchlist"]').first().evaluate((b) => (b as HTMLButtonElement).click())));
  await expect.poll(async () => (await savedTitles(page)).sort()).toEqual(['Amélie', 'Memento']);
  expect(await profileCount(page)).toBe(before + 1);
});

test('without Web Locks two tabs can start two profiles, and the browser goes on with one of them', async ({ page, context }) => {
  // The known limit on an address that is not secure: nothing puts the two starts in a row.
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { value: undefined }));
  const before = await profileCount(page);
  const other = await context.newPage();
  await openSearch(page, 'Memento');
  await openSearch(other, 'Amélie');
  // Both starts leave before either has a cookie.
  let waiting = 0;
  let go!: () => void;
  const both = new Promise<void>((r) => (go = r));
  await context.route(SESSION, async (route) => {
    if (++waiting === 2) go();
    await both;
    await route.continue();
  });
  await addButton(page, 'Memento').click();
  await addButton(other, 'Amélie').click();
  await expect(message(page)).toContainText(t.actions.added('Memento'));
  await expect(message(other)).toContainText(t.actions.added('Amélie'));
  expect(await profileCount(page)).toBe(before + 2);
  const kept = await savedTitles(page);
  expect(kept.length).toBeGreaterThanOrEqual(1);

  // From here on both tabs write into the profile of the cookie that won.
  await openSearch(other, 'Arrival');
  await addButton(other, 'Arrival').click();
  await expect.poll(async () => (await savedTitles(page)).sort()).toEqual([...kept, 'Arrival'].sort());
  expect(await profileCount(page)).toBe(before + 2);
});

test('after a delete two saves at once start one profile, also from a tab left open, and a late answer to the delete harms nothing', async ({ page, context }) => {
  const other = await context.newPage();
  await openSearch(page, 'Memento');
  await addButton(page, 'Memento').click();
  await expect.poll(() => savedTitles(page)).toEqual(['Memento']);
  await openSearch(other, 'Amélie');
  const old = await deviceCookie(context);
  const before = await profileCount(page);

  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/profile', async (route) => {
    if (route.request().method() !== 'DELETE') return route.continue();
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await page.goto('/you/data');
  const reset = page.getByTestId('reset');
  await reset.getByRole('button', { name: t.reset.action }).click();
  await reset.getByRole('alertdialog').getByRole('button', { name: t.reset.action }).click();
  await expect.poll(() => profileCount(page)).toBe(before - 1);

  const third = await context.newPage();
  await openSearch(third, 'Arrival');
  await Promise.all([other, third].map((p) => p.locator('[data-action="watchlist"]').first().evaluate((b) => (b as HTMLButtonElement).click())));
  await expect.poll(async () => (await savedTitles(page)).sort()).toEqual(['Amélie', 'Arrival']);
  const cookie = await deviceCookie(context);
  expect(cookie).not.toBe(old);
  release();
  await expect(reset.getByText(t.reset.done)).toBeVisible();
  expect(await deviceCookie(context)).toBe(cookie);
  expect((await savedTitles(page)).sort()).toEqual(['Amélie', 'Arrival']);
  expect(await profileCount(page)).toBe(before);
});

test('a save still on its way when the profile is deleted fails and starts no profile; its tab then loads in full, and a new tap does', async ({ page, context }) => {
  const other = await context.newPage();
  await openSearch(page, 'Memento');
  await addButton(page, 'Memento').click();
  await expect.poll(() => savedTitles(page)).toEqual(['Memento']);
  const before = await profileCount(page);
  await openSearch(other, 'Amélie');
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await other.route('**/api/v1/reactions', async (route) => {
    await held;
    await route.continue();
  });
  const sent = other.waitForRequest('**/api/v1/reactions');
  await addButton(other, 'Amélie').click();
  await sent;

  await page.goto('/you/data');
  const reset = page.getByTestId('reset');
  await reset.getByRole('button', { name: t.reset.action }).click();
  await reset.getByRole('alertdialog').getByRole('button', { name: t.reset.action }).click();
  await expect(reset.getByText(t.reset.done)).toBeVisible();
  await other.evaluate(() => Object.assign(window, { old: true }));
  release();
  await expect.poll(() => other.evaluate(() => 'old' in window).catch(() => true)).toBe(false);
  expect(await profileCount(page)).toBe(before - 1);

  await addButton(other, 'Amélie').click();
  await expect.poll(() => savedTitles(page)).toEqual(['Amélie']);
  expect(await profileCount(page)).toBe(before);
});

test('films chosen in the About you form start no profile when the profile is deleted while the answers are saved', async ({ page, context }) => {
  await startProfile(page);
  const before = await profileCount(page);
  await page.goto('/onboarding');
  await page.getByTestId('about-film-search').fill('Memento');
  await page.getByRole('button', { name: t.aboutYou.films.addLabel('Memento'), exact: true }).click();
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/profile', async (route) => {
    if (route.request().method() === 'PATCH') await held;
    await route.continue();
  });
  const sent = page.waitForRequest((r) => r.method() === 'PATCH');
  await page.getByTestId('about-continue').click();
  await sent;

  const other = await context.newPage();
  await other.goto('/you/data');
  await confirmReset(other);
  await expect(other.getByTestId('reset').getByText(t.reset.done)).toBeVisible();
  release();
  // The deletion loads this tab in full once its save has ended.
  await expect(page.getByTestId('about-film')).toHaveCount(0);
  await expect(page.getByTestId('about-step')).toBeVisible();
  expect(await profileCount(page)).toBe(before - 1);
});

test('an Undo that puts back a rating and the list mark starts no profile when the profile is deleted between the two', async ({ page, context }) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: MEMENTO, kind: 'love' } })).ok()).toBe(true);
  const before = await profileCount(page);
  await openSearch(page, 'Memento');
  const row = searchRow(page, 'Memento');
  await addButton(page, 'Memento').click();
  await expect(row.getByTestId('row-line')).toHaveText(t.search.onList);
  await openRow(row);
  await row.getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(message(page)).toContainText(t.rating.saved('Memento', t.rating.ok));

  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const saved: string[] = [];
  await page.route('**/api/v1/reactions', async (route) => {
    saved.push(route.request().postDataJSON().kind);
    const response = await route.fetch();
    if (saved.length === 1) await held;
    await route.fulfill({ status: response.status(), json: await response.json() });
  });
  await row.getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect.poll(() => saved).toEqual(['love']);
  const other = await context.newPage();
  await other.goto('/you/data');
  await confirmReset(other);
  await expect(other.getByTestId('reset').getByText(t.reset.done)).toBeVisible();
  await page.evaluate(() => Object.assign(window, { old: true }));
  release();
  // The deletion loads this tab in full once its save has ended.
  await expect.poll(() => page.evaluate(() => 'old' in window).catch(() => true)).toBe(false);
  expect(saved).toEqual(['love']);
  expect(await profileCount(other)).toBe(before - 1);
});

test('a reset that the server refuses ends no save that waits', async ({ page, context }) => {
  await startProfile(page);
  const rows = await openTaste(page);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/reactions', async (route) => {
    await held;
    await route.continue();
  });
  for (const n of [0, 1]) await ratingOf(rows.nth(n), t.rating.ok).click();
  const other = await context.newPage();
  await other.route('**/api/v1/profile', (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 503, json: { error: { code: 'maintenance', message: 'x' } } }) : route.continue()));
  await other.goto('/you/data');
  await confirmReset(other);
  await expect(other.getByTestId('reset').getByText(t.reset.failed)).toBeVisible();
  release();
  await expect.poll(async () => ((await (await page.request.get('/api/v1/profile/lists')).json()) as { history: unknown[] }).history.length).toBe(2);
  await expect(message(page)).toHaveCount(0);
});

test('a form of answers sent empty starts no profile', async ({ page, context }) => {
  const before = await profileCount(page);
  await page.goto('/onboarding');
  await page.getByTestId('about-continue').click();
  await expect(tasteRows(page).first()).toBeVisible();
  expect(await deviceCookie(context)).toBeUndefined();
  expect(await profileCount(page)).toBe(before);
});

test('a link to films like one film shows its picks and starts no profile; a mark there does', async ({ page, context }) => {
  const before = await profileCount(page);
  await page.goto(`/?like=${MEMENTO}`);
  await expect(pickCards(page)).toHaveCount(5);
  await page.waitForLoadState('networkidle');
  expect(await deviceCookie(context)).toBeUndefined();
  expect(await profileCount(page)).toBe(before);
  await pickCards(page).first().getByRole('button', { name: t.actions.watchlist }).click();
  await expect.poll(async () => (await savedTitles(page)).length).toBe(1);
  expect(await profileCount(page)).toBe(before + 1);
});

test('the new releases show to a browser without a profile; "Add to list" starts one, and its age rule then holds', async ({ page, context }) => {
  const before = await profileCount(page);
  const starts = countStarts(context);
  await page.goto('/new-releases?view=soon');
  await expect(page.getByTestId('release-row').first()).toBeVisible();
  await page.goto('/');
  const shelf = page.getByTestId('release-shelf');
  await expect(shelf.getByTestId('release-row')).toHaveCount(3);
  await expect(page.getByTestId('releases-soon')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await deviceCookie(context)).toBeUndefined();
  expect(starts.asked).toBe(0);

  const arrival = shelf.getByTestId('release-row').filter({ has: page.getByRole('heading', { level: 3, name: 'Arrival', exact: true }) });
  await openRow(arrival);
  await arrival.getByRole('button', { name: t.actions.watchlist }).click();
  await expect.poll(() => savedTitles(page)).toEqual(['Arrival']);
  expect(await profileCount(page)).toBe(before + 1);

  const answer = async (data: object) => expect((await page.request.patch('/api/v1/profile', { data })).ok()).toBe(true);
  await answer({ birthYear: new Date().getUTCFullYear() - 15 });
  await page.reload();
  await expect(shelf.getByTestId('release-row').first()).toBeVisible();
  await expect(page.getByTestId('releases-rated-only')).toHaveText(t.releases.ratedOnly);
  await expect(page.getByTestId('releases-soon')).toHaveCount(0);

  await answer({ birthYear: null, about: { ...EMPTY_ABOUT, watchWith: ['kids'] } });
  await page.reload();
  await expect(shelf.getByTestId('release-row')).toHaveCount(1);
  await expect(shelf.locator('h3')).toHaveText('Paddington 2');
  await expect(page.getByTestId('releases-soon')).toHaveCount(0);
});

test.describe('a blocked cookie', () => {
  /** Saves on each page of the app and expects the reason beside the save. */
  async function expectReasonEverywhere(page: Page) {
    const reason = t.actions.cookieBlocked;
    await openSearch(page, 'Memento');
    await addButton(page, 'Memento').click();
    await expect(message(page)).toContainText(reason);
    await expect(addButton(page, 'Memento')).toHaveText(t.actions.watchlist);
    await message(page).getByRole('button', { name: t.actions.tryAgain }).click();
    await expect(message(page)).toContainText(reason);

    await askMood(page);
    await pickCards(page).first().getByRole('button', { name: t.actions.watchlist }).click();
    await expect(pickCards(page).first()).toContainText(reason);

    await page.goto('/onboarding');
    await page.getByTestId('about-year-input').fill('1990');
    await page.getByTestId('about-continue').click();
    await expect(page.getByTestId('about-status')).toHaveText(reason);
    await openTaste(page);
    await ratingOf(tasteRows(page).first(), t.rating.loved).click();
    await expect(page.getByText(reason)).toBeVisible();
    await expect(ratingOf(tasteRows(page).first(), t.rating.loved)).toHaveAttribute('aria-checked', 'false');
  }

  test('in a browser that keeps no cookie every save says so, and no profile is asked for', async ({ page, context }) => {
    await context.addInitScript(() => Object.defineProperty(Document.prototype, 'cookie', { get: () => '', set: () => {} }));
    const before = await profileCount(page);
    const starts = countStarts(context);
    await expectReasonEverywhere(page);
    expect(starts.asked).toBe(0);
    expect(await profileCount(page)).toBe(before);
  });

  test('when only the profile cookie does not come back, each page asks once and then stops', async ({ page, context }) => {
    // The answer is made here: the real one would put the cookie into the browser.
    await context.route(SESSION, (route) => route.fulfill({ json: { started: true } }));
    const before = await profileCount(page);
    const starts = countStarts(context);
    await expectReasonEverywhere(page);
    // Four pages were opened, and the second save on Search and the retry asked for nothing more.
    expect(starts.asked).toBe(4);
    expect(await deviceCookie(context)).toBeUndefined();
    expect(await profileCount(page)).toBe(before);

    // A page restored from the back-forward cache looks again, so allowed cookies count at once.
    await openSearch(page, 'Memento');
    await addButton(page, 'Memento').click();
    await expect(message(page)).toContainText(t.actions.cookieBlocked);
    await context.unroute(SESSION);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await message(page).getByRole('button', { name: t.actions.tryAgain }).click();
    await expect.poll(() => savedTitles(page)).toEqual(['Memento']);
  });
});
