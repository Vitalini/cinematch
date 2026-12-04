import { expect, test, type Page } from '@playwright/test';
import { aboutSentence } from '../src/components/about-sentence.ts';
import { t } from '../src/i18n/index.ts';
import { readFixture } from '../src/db/load-fixture.ts';
import type { AboutYou } from '../src/server/about-answers.ts';

test('skip the optional About you form once and continue with zero ratings', async ({ page }) => {
  await page.goto('/onboarding');
  const step = page.getByTestId('about-step');
  await expect(step).toContainText(t.aboutYou.lead);
  await expect(step.locator('.lead')).toHaveText(t.aboutYou.lead);
  await step.getByTestId('about-skip').click();
  await expect(page.getByTestId('onboarding-film')).toHaveCount(30);
  await expect(page.getByTestId('progress')).toHaveText(t.onboarding.progress(0, 10));
  await expect(page.getByTestId('onboarding-continue')).toBeEnabled();
  await page.reload();
  await expect(page.getByTestId('onboarding-film')).toHaveCount(30);
  await expect(step).toHaveCount(0);
  expect(await (await page.request.get('/api/v1/profile')).json()).toMatchObject({ birthYear: null, marked: 0 });
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);
});

test('save the About you year, then change and remove it on History', async ({ page }) => {
  await page.goto('/onboarding');
  const step = page.getByTestId('about-step');
  await step.getByLabel(t.age.label, { exact: true }).fill('1990');
  await step.getByTestId('about-continue').click();
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  await expect(step).toHaveCount(0);
  await page.goto('/history');
  const field = page.getByTestId('history-age');
  await expect(field.getByTestId('birth-year-input')).toHaveValue('1990');
  await page.reload();
  await expect(step).toHaveCount(0);
  await expect(field.getByTestId('birth-year-input')).toHaveValue('1990');
  await field.getByTestId('birth-year-input').fill('1960');
  await field.getByTestId('age-save').click();
  await expect(field.getByRole('status')).toHaveText(t.age.saved(1960));
  await page.reload();
  await expect(field.getByTestId('birth-year-input')).toHaveValue('1960');
  await field.getByTestId('age-remove').click();
  await expect(field.getByRole('status')).toHaveText(t.age.removed);
  await page.reload();
  await expect(field.getByTestId('birth-year-input')).toHaveValue('');
  await expect(field.getByTestId('age-remove')).toHaveCount(0);
  await expect(step).toHaveCount(0);
});

test('History year enables child-safe cozy picks; changing and removing it persists', async ({ page }) => {
  await page.goto('/history');
  const field = page.getByTestId('history-age');
  const childYear = String(new Date().getUTCFullYear() - 11);
  await field.getByTestId('birth-year-input').fill(childYear);
  await field.getByTestId('age-save').click();
  await expect(field.getByRole('status')).toHaveText(t.age.saved(Number(childYear)));
  await page.reload();
  await expect(field.getByTestId('birth-year-input')).toHaveValue(childYear);
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('film-card').first()).toBeVisible();
  await expect(page.getByTestId('understood-suitability')).toHaveText(t.understood.suitability.child);
  const familyTitles = ['Paddington 2', 'My Neighbor Totoro', "Kiki's Delivery Service", 'Coco', 'Groundhog Day', 'Pride & Prejudice', 'Perfect Days', 'The Straight Story', 'Still Walking'];
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  for (const title of await page.getByTestId('film-card').getByRole('heading').allTextContents()) {
    expect(familyTitles).toContain(title);
  }
  await page.goto('/history');
  await field.getByTestId('birth-year-input').fill('1990');
  await field.getByTestId('age-save').click();
  await expect(field.getByRole('status')).toHaveText(t.age.saved(1990));
  await page.reload();
  await expect(field.getByTestId('birth-year-input')).toHaveValue('1990');
  await field.getByTestId('age-remove').click();
  await expect(field.getByRole('status')).toHaveText(t.age.removed);
  await page.reload();
  await expect(field.getByTestId('birth-year-input')).toHaveValue('');
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  await expect(page.getByTestId('understood-suitability')).toHaveCount(0);
});

test('Drama loads its pack and ten ratings earn Drama Explorer on Taste and Stats', async ({ page }) => {
  await page.goto('/onboarding');
  await page.getByTestId('about-step').getByTestId('about-skip').click();
  const chip = page.getByTestId('theme-chip').and(page.locator('[data-theme="drama"]'));
  await expect(chip).toContainText(t.themes.drama.label);
  const loaded = page.waitForResponse((r) => r.url().endsWith('/api/v1/onboarding?pack=drama'));
  await chip.click();
  const response = await loaded;
  expect(response.ok()).toBe(true);
  const pack = await response.json() as { films: { id: string }[] };
  expect(pack.films).toHaveLength(22);
  const fixture = readFixture();
  const ordered = pack.films.map(({ id }) => {
    const film = fixture.find((f) => f.id === id);
    expect(film).toBeDefined();
    return film!;
  });
  const primary = ordered.filter((f) => f.primary_genre === 'drama');
  expect(primary).toHaveLength(7);
  expect(ordered.slice(0, primary.length)).toEqual(primary);
  for (const tier of [primary, ordered.slice(primary.length)]) {
    for (let i = 1; i < tier.length; i++) expect(tier[i - 1]!.sitelinks).toBeGreaterThanOrEqual(tier[i]!.sitelinks);
  }
  const groups = ordered.flatMap((f) => f.series_qid ? [f.series_qid] : []);
  expect(new Set(groups).size).toBe(groups.length);
  const tiles = page.getByTestId('onboarding-film');
  await expect(tiles).toHaveCount(pack.films.length);
  expect(await tiles.evaluateAll((els) => els.map((el) => el.getAttribute('data-film-id')))).toEqual(pack.films.map((film) => film.id));
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  const badge = page.getByTestId('badge').and(page.locator('[data-badge="drama:rated"]'));
  await expect(badge.getByTestId('badge-progress')).toHaveText(t.badges.progress(0, 10));
  for (let i = 0; i < 10; i++) {
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
    await tiles.nth(i).getByRole('radio', { name: t.rating.ok, exact: true }).click();
    expect((await saved).ok()).toBe(true);
    if (i === 0) await expect(badge.getByTestId('badge-progress')).toHaveText(t.badges.progress(1, 10));
  }
  await expect(badge.getByTestId('badge-name')).toHaveText(t.themes.drama.rated);
  await expect(badge).toHaveAttribute('data-earned', 'true');
  await expect(badge.getByTestId('badge-progress')).toHaveText(t.badges.progress(10, 10));
  await expect(page.getByTestId('progress')).toHaveText(t.onboarding.progressDone(10));
  await page.getByTestId('pack-default').click();
  await expect(tiles).toHaveCount(30);
  await expect(page.getByTestId('pack-default')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/stats');
  await expect(badge).toHaveAttribute('data-earned', 'true');
  await expect(badge.getByTestId('badge-progress')).toHaveText(t.badges.progress(10, 10));
  await expect(page.getByTestId('stats-film-ratings').locator('[data-level="ok"]')).toContainText(t.stats.levelCount(10, 100));
});

/** Whole Taste tiles between the header (when on screen) and the Taste bar, and the document width. */
const tasteLayout = (page: Page) =>
  page.evaluate(() => {
    const footer = document.querySelector('.taste-bar')!.getBoundingClientRect();
    const header = document.querySelector('header')?.getBoundingClientRect();
    const top = header && header.top <= 0 && header.bottom > 0 ? header.bottom : 0;
    const bottom = footer.top >= 0 && footer.top < innerHeight ? footer.top : innerHeight;
    const whole = [...document.querySelectorAll('[data-testid="onboarding-film"]')].filter((el) => {
      const box = el.getBoundingClientRect();
      return box.top >= top && box.bottom <= bottom && box.left >= 0 && box.right <= 390;
    }).length;
    return { whole, width: document.documentElement.scrollWidth };
  });

/** A long starting point: two loved genres, one never genre, one era, an intensity and a company. */
const longAnswers: AboutYou = { watchWith: ['friends'], lovedGenres: ['comedy', 'drama'], neverGenres: ['horror'], eras: ['1990s_2000s'], intensity: 'some_tension' };

for (const colorScheme of ['light', 'dark'] as const) {
  for (const state of ['filled', 'invite'] as const) {
    test(`Taste shows four whole films on its first 390 px screen, six once scrolled, and no sideways scroll, ${state === 'filled' ? 'with the summary' : 'with the invitation'}, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme });
      await page.goto('/onboarding');
      if (state === 'filled') {
        await expect(page.getByTestId('about-step')).toBeVisible();
        expect((await page.request.patch('/api/v1/profile', { data: { about: longAnswers } })).ok()).toBe(true);
        await page.reload();
        await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
      } else {
        await page.getByTestId('about-step').getByTestId('about-skip').click();
        await expect(page.getByTestId('onboarding-film')).toHaveCount(30);
      }
      await page.evaluate(() => document.fonts.ready);
      // The starting point keeps its heading for screen readers, the whole text and a whole tap target for its action.
      const summary = page.getByTestId('about-summary');
      await expect(summary).toHaveAttribute('data-state', state);
      await expect(summary).toHaveAccessibleName(t.aboutYou.summaryTitle);
      await expect(summary.getByTestId('about-summary-text')).toHaveText(state === 'filled' ? aboutSentence(longAnswers)! : t.aboutYou.inviteLead);
      const edit = (await summary.getByTestId('about-edit').boundingBox())!;
      expect(Math.min(edit.width, edit.height)).toBeGreaterThanOrEqual(44);
      // The first screen: the Taste head, the starting point in one row, one row of theme chips and the search above the films.
      const first = await tasteLayout(page);
      expect(first.whole).toBeGreaterThanOrEqual(4);
      expect(first.width).toBeLessThanOrEqual(390);
      // The chips scroll inside their row; a chip reached by the keyboard shows whole.
      const last = page.getByTestId('theme-chip').last();
      await last.focus();
      const box = (await last.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      // One screen of the grid.
      await page.getByTestId('onboarding-film').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
      const screen = await tasteLayout(page);
      expect(screen.whole).toBeGreaterThanOrEqual(6);
      expect(screen.width).toBeLessThanOrEqual(390);
    });
  }
}
