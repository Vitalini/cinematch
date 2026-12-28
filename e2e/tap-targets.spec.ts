import { t } from '../src/i18n/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { openRow } from './lists.ts';
import { openDetail, showPick } from './pick-helpers.ts';
import { openPacks, openSearch, showAllFilms, tasteRows } from './taste.ts';

/** The smallest hit area a control may have on the phone viewport, in CSS pixels. */
const MIN_TAP = 44;

type Size = { what: string; width: number; height: number };

/** Every visible interactive control on the page with its hit box. */
const measure = (page: Page): Promise<Size[]> =>
  page.evaluate(() => {
    const controls = document.querySelectorAll<HTMLElement>('a[href], button, select, input:not([type="hidden"]), textarea, [role="option"]');
    return [...controls].flatMap((el) => {
      if (el.closest('.visually-hidden, [hidden]')) return [];
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return [];
      // A radio drawn as a segment is an invisible input over its label: the input is the hit box.
      const label = el.getAttribute('aria-label') ?? el.closest('label')?.textContent ?? el.textContent ?? '';
      const what = `${el.tagName.toLowerCase()} "${label.trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
      return [{ what, width: Math.round(box.width * 10) / 10, height: Math.round(box.height * 10) / 10 }];
    });
  });

/**
 * The document width. A phone browser widens its layout viewport to fit content that overflows,
 * so `innerWidth` grows with the page; the check is against the 390 px screen instead.
 */
const pageWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);

/** Measures the page and fails with every control under the minimum. */
async function expectTapTargets(page: Page, screen: string) {
  const sizes = await measure(page);
  expect(sizes.length, `${screen}: no controls found`).toBeGreaterThan(0);
  const small = sizes.filter((s) => Math.min(s.width, s.height) < MIN_TAP).map((s) => `${s.what} ${s.width}×${s.height}`);
  const smallest = Math.min(...sizes.map((s) => Math.min(s.width, s.height)));
  console.log(`tap targets, ${screen}: ${sizes.length} controls, smallest side ${smallest}px`);
  expect.soft(small, `${screen}: controls under ${MIN_TAP}px`).toEqual([]);
}

test('every control is at least 44 px in its smaller side on a 390 px phone', async ({ page }) => {
  expect(page.viewportSize()?.width).toBe(390);

  await page.goto('/onboarding');
  await expect(page.getByTestId('about-step')).toBeVisible();
  await page.getByTestId('about-more').click();
  await expectTapTargets(page, 'About you form');
  const targets = page.getByTestId('about-step').locator('[data-testid="about-chip"], [data-testid="about-intensity"] .segment, [data-testid="about-year-input"], [data-testid="about-film-search"], [data-testid="about-continue"], [data-testid="about-skip"], [data-testid="about-more"]');
  expect(await targets.count()).toBe(38);
  for (const target of await targets.all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(MIN_TAP);
  await page.getByTestId('about-step').getByTestId('about-skip').click();
  await expect(page.getByTestId('onboarding-film')).toHaveCount(6);
  await expectTapTargets(page, 'onboarding');
  await openSearch(page);
  await expectTapTargets(page, 'Taste, the film search');
  await openPacks(page);
  await page.getByTestId('all-packs').click();
  await expectTapTargets(page, 'Taste, the packs');
  const rows = tasteRows(page);
  await showAllFilms(page);
  for (let i = 0; i < 10; i++) await rows.nth(i).getByRole('radio', { name: i < 3 ? t.rating.loved : t.rating.ok, exact: true }).click();
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);

  await expect(page.getByTestId('film-card')).toHaveCount(5);
  await page.getByTestId('request-change').click();
  await expect(page.locator('.taste-note')).toBeVisible();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards).toHaveCount(5);
  await expectTapTargets(page, 'picks');
  // "Change" opens the moods and the typed request; the limits open from their line.
  await page.getByTestId('request-change').click();
  await expect(page.locator('.mood').first()).toBeVisible();
  await expectTapTargets(page, 'the chooser over the picks');
  await page.getByTestId('filters-toggle').click();
  await expect(page.getByTestId('filters-panel')).toBeVisible();
  await expectTapTargets(page, 'limits open');
  await page.getByTestId('limits-done').click();
  await expect(page.getByTestId('filters-panel')).toBeHidden();

  const watchlist = cards.nth(0).locator('[data-action="watchlist"]');
  await watchlist.click();
  await expect(watchlist).toBeEnabled();
  await watchlist.click();
  await expect(cards.nth(0).getByTestId('inline-message')).toContainText(t.actions.removedHere);
  await expectTapTargets(page, 'picks with a message');
  await cards.nth(0).getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(cards.nth(0).getByTestId('inline-message')).toHaveText(t.actions.undoneOnly);
  await openDetail(await showPick(page, 1));
  await expect(cards.nth(1).getByTestId('rating-choice')).toBeVisible();
  await expectTapTargets(page, 'rating choices');
  await cards.nth(1).getByRole('radio', { name: t.rating.ok, exact: true }).click();
  await expect(cards.nth(1).getByTestId('inline-message')).toContainText(t.rating.savedNext);
  await expect(cards.nth(1).getByRole('radio', { name: t.rating.ok, exact: true })).toHaveAttribute('aria-checked', 'true');

  await page.goto('/list');
  const saved = page.getByTestId('watchlist').getByTestId('list-film');
  await expect(saved).toHaveCount(1);
  await openRow(saved);
  await expectTapTargets(page, 'my list, a film open');
  await saved.locator('[aria-expanded="false"]').click();
  await expect(saved.getByTestId('rating-choice')).toBeVisible();
  await expectTapTargets(page, 'my list, a film to rate');

  await page.goto('/list?view=history');
  const rated = page.getByTestId('history').getByTestId('list-film');
  await openRow(rated.first());
  await expectTapTargets(page, 'history, a film open');

  await page.goto('/new-releases');
  const released = page.getByTestId('release-row');
  await openRow(released.filter({ hasText: 'Arrival' }));
  await expectTapTargets(page, 'new releases, a film open');
  await page.goto('/new-releases?view=soon');
  await openRow(released.first());
  await expectTapTargets(page, 'coming soon, a film open');

  await page.goto('/search?q=the');
  const found = page.getByTestId('search-film');
  await openRow(found.first());
  await expect(found.first().getByTestId('films-like-this')).toBeVisible();
  await expectTapTargets(page, 'search, a film open');
  await page.goto('/search?q=breaking%20bad');
  await openRow(page.getByTestId('search-series').first());
  await expectTapTargets(page, 'search, a series open');
  await page.goto('/search');
  await expect(page.locator('.search-group').first()).toBeVisible();
  await expectTapTargets(page, 'search, the start');

  await page.goto('/?like=Q20382729');
  await expect(cards.first()).toBeVisible();
  await expect(page.locator('[data-modifier]')).toHaveCount(4);
  await expectTapTargets(page, 'films like one film');

  await page.goto('/stats');
  await expect(page.getByTestId('stats')).toBeVisible();
  await expectTapTargets(page, 'stats');

  await page.goto('/you');
  await expect(page.getByTestId('you')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('badges')).toBeVisible();
  await expectTapTargets(page, 'you');

  expect((await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190908', kind: 'hide' } })).ok()).toBe(true);
  await page.goto('/you/hidden');
  await expect(page.getByTestId('hidden-film').first()).toBeVisible();
  await expectTapTargets(page, 'hidden films');
  await page.getByRole('button', { name: /^Show .* again$/ }).first().click();
  await expect(page.getByTestId('inline-message')).toBeVisible();
  await expectTapTargets(page, 'hidden films, a film shown again');

  await page.goto('/you/data');
  await page.getByRole('button', { name: t.reset.action, exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expectTapTargets(page, 'your data, confirmation');

  await page.goto('/about');
  await expectTapTargets(page, 'about');
});

test('admin screens and the title editor have 44 px controls and no sideways page scroll', async ({ page }) => {
  expect(page.viewportSize()?.width).toBe(390);
  for (const [route, heading, endpoint] of [
    ['/admin', 'Overview', '/overview'],
    ['/admin/titles', 'Titles', '/titles'],
    ['/admin/add', 'Add a title', null],
    ['/admin/jobs', 'Jobs', '/jobs'],
    ['/admin/profiles', 'Profiles', '/profiles'],
    ['/admin/backups', 'Backups', '/backups'],
  ] as const) {
    const loaded = endpoint ? page.waitForResponse((r) => new URL(r.url()).pathname === `/api/admin${endpoint}` && r.request().method() === 'GET') : null;
    await page.goto(route);
    if (loaded) expect((await loaded).ok()).toBe(true);
    await expect(page.getByRole('heading', { name: heading, exact: true, level: 1 })).toBeVisible();
    await expect(page.locator('.admin').getByText('Loading…', { exact: true })).toHaveCount(0);
    await expectTapTargets(page, route);
    expect.soft(await pageWidth(page), `${route}: sideways page scroll`).toBeLessThanOrEqual(390);
  }
  await page.goto('/admin/titles?q=Arrival&open=film:Q20382729');
  await expect(page.getByRole('slider', { name: 'Tone', exact: true })).toBeVisible();
  await expectTapTargets(page, 'admin title editor');
  expect.soft(await pageWidth(page), 'sideways page scroll').toBeLessThanOrEqual(390);
  await page.goto('/admin/titles?q=Breaking+Bad&open=series:Q1079');
  await page.getByRole('button', { name: 'Delete title', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectTapTargets(page, 'admin confirmation');
  expect.soft(await pageWidth(page), 'sideways page scroll').toBeLessThanOrEqual(390);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
});
