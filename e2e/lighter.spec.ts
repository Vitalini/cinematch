import { expect, test, type Page } from '@playwright/test';
import { shownGenre } from '../src/components/film-label.ts';
import { genreLabel, t } from '../src/i18n/index.ts';
import type { FilmView } from '../src/server/films.ts';

const cards = (page: Page) => page.getByTestId('film-card');
const titles = (page: Page) => cards(page).getByRole('heading').allTextContents();

async function mood(page: Page, id: 'cozy' | 'feel_good') {
  const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
  await page.getByRole('button', { name: t.moods[id].label, exact: false }).click();
  const answer = await response;
  expect(answer.ok()).toBe(true);
  const data = await answer.json() as { items: { film: FilmView }[] };
  await expect(cards(page).getByRole('heading')).toHaveText(data.items.map(({ film }) => film.title));
  await expect(cards(page)).toHaveCount(5);
  return data;
}

test.beforeEach(() => test.setTimeout(30_000));

test('the first phone screen holds all twelve moods and a one-line invitation', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('first-run')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const tiles = page.locator('.mood');
  await expect(tiles).toHaveCount(12);
  expect((await tiles.first().boundingBox())!.y).toBeLessThanOrEqual(220);
  for (const tile of await tiles.all()) {
    const box = (await tile.boundingBox())!;
    // The plan's target; part A measured the last row at 601.
    expect(box.y + box.height).toBeLessThanOrEqual(771);
  }
  expect((await page.getByTestId('first-run').boundingBox())!.height).toBeLessThanOrEqual(48);
});

test('five cards show one genre each and disclose the detail on demand', async ({ page }) => {
  await page.goto('/');
  const data = await mood(page, 'cozy');
  await page.evaluate(() => document.fonts.ready);
  // One card fits a phone screen whole, from its title to its last control.
  for (const card of await cards(page).all()) expect((await card.boundingBox())!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  for (let i = 0; i < 5; i++) {
    const card = cards(page).nth(i);
    const film = data.items[i]!.film;
    const genre = shownGenre(film);
    expect(genre).toBeDefined();
    await expect(card.locator('.card-facts > span').first()).toHaveText([
      film.year, film.runtimeMin == null ? t.card.unknownRuntime : t.card.minutes(film.runtimeMin), genreLabel(genre!),
    ].filter((x) => x != null).join(' · '));
    await expect(card.getByTestId('card-details')).toBeHidden();
    await expect(card.getByTestId('card-more')).toHaveAttribute('aria-expanded', 'false');
  }
  const card = cards(page).first();
  await card.getByTestId('card-more').click();
  await expect(card.getByTestId('card-more')).toHaveAttribute('aria-expanded', 'true');
  await expect(card.getByTestId('card-details')).toBeVisible();
  await expect(card.getByTestId('rating-choice')).toBeVisible();
});

test('Not this replaces only slot two and Undo restores it without another picks request', async ({ page }) => {
  await page.goto('/');
  await mood(page, 'cozy');
  const before = await titles(page);
  let requests = 0;
  page.on('request', (r) => { if (r.url().endsWith('/api/v1/recommend') && r.method() === 'POST') requests++; });
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/v1/recommend', async (route) => { await held; await route.continue(); });
  try {
    await cards(page).nth(1).getByRole('button', { name: t.actions.notThis, exact: true }).click();
    await expect(cards(page).nth(1).getByTestId('card-replacing')).toHaveText(t.tonight.replacing);
    await expect(cards(page).nth(1)).toHaveAttribute('aria-busy', 'true');
    // The slot keeps its place while the other four stay readable.
    expect(await titles(page)).toEqual(before.filter((_, i) => i !== 1));
    release();
    await expect(cards(page).nth(1).getByRole('heading')).not.toHaveText(before[1]!);
    await expect(page.getByTestId('card-replacing')).toHaveCount(0);
    await expect(cards(page)).toHaveCount(5);
    const after = await titles(page);
    for (const i of [0, 2, 3, 4]) expect(after[i]).toBe(before[i]);
    await expect(cards(page).nth(1).getByRole('heading')).toBeFocused();
    await expect(page.getByTestId('inline-message')).toContainText(t.actions.outOfPicks(before[1]!));
    const replacementRequests = requests;
    expect(replacementRequests).toBeGreaterThan(0);
    await page.getByTestId('inline-message').getByRole('button', { name: t.actions.undo, exact: true }).click();
    await expect(cards(page).getByRole('heading')).toHaveText(before);
    await expect(cards(page).nth(1).getByRole('heading')).toBeFocused();
    expect(requests).toBe(replacementRequests);
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('another mood excludes this visit’s picks and returning restores the same ordered five', async ({ page }) => {
  await page.goto('/');
  await mood(page, 'cozy');
  const cozy = await titles(page);
  await mood(page, 'feel_good');
  const feelGood = await titles(page);
  for (const title of feelGood) expect(cozy).not.toContain(title);
  await mood(page, 'cozy');
  expect(await titles(page)).toEqual(cozy);
});

test('the two-line filters row reveals controls and reflects the runtime and company', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByTestId('filters-toggle');
  const panel = page.getByTestId('filters-panel');
  await expect(panel).toBeHidden();
  await expect(page.getByTestId('filters-summary')).toHaveText(t.tonight.filtersSummary(t.runtime.any, t.company.solo));
  await page.evaluate(() => document.fonts.ready);
  // Two lines, the name over the summary: 51 px as built, never under a tap target.
  const height = (await toggle.boundingBox())!.height;
  expect(height).toBeGreaterThanOrEqual(44);
  expect(height).toBeLessThanOrEqual(56);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toBeVisible();
  await expect(page.getByLabel(t.tonight.textLabel)).toBeVisible();
  await page.getByRole('radio', { name: t.runtime.upTo(100), exact: true }).check();
  await expect(page.getByTestId('filters-summary')).toHaveText(t.tonight.filtersSummary(t.runtime.upTo(100), t.company.solo));
});

test.describe('laptop', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
  test('a card has its title beside the text', async ({ page }) => {
    await page.goto('/');
    await mood(page, 'cozy');
    await page.evaluate(() => document.fonts.ready);
    for (const card of await cards(page).all()) {
      const block = (await card.locator('.card-block').boundingBox())!;
      const content = (await card.locator('.card-content').boundingBox())!;
      expect(block.x + block.width).toBeLessThanOrEqual(content.x);
      expect(Math.abs(block.y - content.y)).toBeLessThanOrEqual(1);
    }
  });

  test('all moods fit the viewport without wrapped labels or sideways scroll', async ({ page }) => {
    await page.goto('/');
    await mood(page, 'cozy');
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('.mood')).toHaveCount(12);
    for (const item of await page.locator('.mood').all()) {
      const box = (await item.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(900);
    }
    for (const label of await page.locator('.mood-label').all()) {
      const lines = await label.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      });
      expect(lines).toBe(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  });
});

test('More questions hides never genres and eras until opened and a saved era reopens it', async ({ page }) => {
  await page.goto('/onboarding');
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'first');
  await expect(page.getByTestId('about-never')).toHaveCount(0);
  await expect(page.getByTestId('about-eras')).toHaveCount(0);
  await page.getByTestId('about-more').click();
  await expect(page.getByTestId('about-never').getByTestId('about-chip').first()).toBeVisible();
  await expect(page.getByTestId('about-eras').getByTestId('about-chip').first()).toBeVisible();
  const era = page.getByTestId('about-eras').locator('[data-value="1990s_2000s"]');
  await era.click();
  await page.getByTestId('about-continue').click();
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  await page.goto('/onboarding?about=edit');
  await page.reload();
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'edit');
  await expect(page.getByTestId('about-more')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('about-more-panel')).toBeVisible();
  await expect(era).toHaveAttribute('aria-pressed', 'true');
});

test('film-only stats omit the series split and count Not for me in time watched', async ({ page }) => {
  await page.goto('/stats');
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  for (const [filmId, kind] of [['Q20382729', 'seen'], ['Q60834962', 'dislike']] as const) {
    expect((await page.request.post('/api/v1/reactions', { data: { filmId, kind } })).ok()).toBe(true);
  }
  await page.reload();
  await expect(page.getByTestId('stat-films')).toContainText('2');
  await expect(page.getByTestId('stats-series-ratings')).toHaveCount(0);
  await expect(page.getByTestId('stats')).not.toContainText(t.stats.emptyTitle);
  await expect(page.getByTestId('stats-film-ratings').locator('[data-level="not_for_me"]')).toContainText(t.stats.levelCount(1, 50));
  // Arrival (116) plus Dune (155), even though Dune was Not for me.
  await expect(page.getByTestId('stat-time')).toContainText(`${t.stats.hours(4)} ${t.stats.minutes(31)}`);
});

test('favourite search results end above the sticky About you bar', async ({ page }) => {
  await page.goto('/onboarding');
  // Toy Story is absent from the browser fixture. Use its existing family film instead.
  await page.getByTestId('about-film-search').fill('Paddington');
  await expect(page.getByTestId('about-film-add')).toHaveCount(1);
  await expect(page.getByTestId('about-film-add')).toHaveAccessibleName(t.aboutYou.films.addLabel('Paddington 2'));
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(async () => {
    const bar = (await page.getByTestId('about-bar').boundingBox())!;
    const rows = await page.locator('.search-results li').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    return rows.length > 0 && rows.every((row) => row.top >= 0 && row.bottom <= bar.y);
  }).toBe(true);
});

test('History times out a silent lists request and Try again loads the lists', async ({ page }) => {
  await page.goto('/stats');
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: 'Q20382729', kind: 'seen' } })).ok()).toBe(true);
  await page.route('**/api/v1/profile/lists', () => {});
  await page.goto('/history');
  await expect(page.getByTestId('state-slow')).toHaveText(t.tonight.slow, { timeout: 8_000 });
  const error = page.getByTestId('lists-error');
  await expect(error).toContainText(t.errors.timeout, { timeout: 10_000 });
  const retry = error.getByRole('button', { name: t.tonight.retry, exact: true });
  await expect(retry).toBeVisible();
  await page.unroute('**/api/v1/profile/lists');
  await retry.click();
  await expect(page.getByTestId('history').getByTestId('list-film')).toHaveCount(1);
  await expect(page.getByTestId('history')).toContainText('Arrival');
  await expect(error).toHaveCount(0);
});
