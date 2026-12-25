import { expect, test, type Page } from '@playwright/test';
import { choosePack, openPacks, openTaste, packProgress, ratingOf, showAllFilms, tasteRows } from './taste.ts';
import { t } from '../src/i18n/index.ts';
import { readFixture } from '../src/db/load-fixture.ts';
import { titlesOf } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openIn } from './theme.ts';

/** Sets the year in About you, opened from You; an empty value removes it. */
async function setYear(page: Page, year: string) {
  await page.goto('/you');
  await page.getByTestId('you-about').click();
  await page.getByTestId('about-year-input').fill(year);
  await page.getByTestId('about-continue').click();
  await expect(page).toHaveURL(/\/you$/);
}

test('skip the optional About you form once and continue with zero ratings', async ({ page }) => {
  await page.goto('/onboarding');
  const step = page.getByTestId('about-step');
  await expect(step).toContainText(t.aboutYou.lead);
  await expect(step.locator('.lead')).toHaveText(t.aboutYou.lead);
  await step.getByTestId('about-skip').click();
  await expect(tasteRows(page)).toHaveCount(6);
  await expect(page.getByTestId('progress')).toHaveText(`0 ${t.onboarding.total(0)}`);
  await expect(page.getByTestId('onboarding-continue')).toBeEnabled();
  await page.reload();
  await expect(tasteRows(page)).toHaveCount(6);
  await expect(step).toHaveCount(0);
  expect(await (await page.request.get('/api/v1/profile')).json()).toMatchObject({ birthYear: null, marked: 0 });
  await page.getByTestId('onboarding-continue').click();
  await expect(page).toHaveURL(/\/$/);
});

test('save the About you year, then change and remove it from You', async ({ page }) => {
  await page.goto('/onboarding');
  const step = page.getByTestId('about-step');
  const row = page.getByTestId('you-about');
  await step.getByLabel(t.age.label, { exact: true }).fill('1990');
  await step.getByTestId('about-continue').click();
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  await page.goto('/you');
  await expect(row).toContainText('Born 1990');
  await setYear(page, '1960');
  await expect(row).toContainText('Born 1960');
  await page.reload();
  await expect(row).toContainText('Born 1960');
  await setYear(page, '');
  await expect(row).toContainText(t.you.aboutEmpty);
  await page.goto('/onboarding');
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  await expect(step).toHaveCount(0);
});

test('a child’s year gives child-safe cozy picks until it is changed or removed', async ({ page }) => {
  await setYear(page, String(new Date().getUTCFullYear() - 11));
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('film-card').first()).toBeVisible();
  await expect(page.getByTestId('understood-suitability')).toHaveText(t.understood.suitability.child);
  const familyTitles = ['Paddington 2', 'My Neighbor Totoro', "Kiki's Delivery Service", 'Coco', 'Groundhog Day', 'Pride & Prejudice', 'Perfect Days', 'The Straight Story', 'Still Walking'];
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  for (const title of await titlesOf(page)) {
    expect(familyTitles).toContain(title);
  }
  for (const year of ['1990', '']) {
    await setYear(page, year);
    expect(await (await page.request.get('/api/v1/profile')).json()).toMatchObject({ birthYear: year ? Number(year) : null });
  }
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('film-card')).toHaveCount(5);
  await expect(page.getByTestId('understood-suitability')).toHaveCount(0);
});

test('a teen’s searches say that titles are limited, and a refused film is found only without the year', async ({ page }) => {
  const refused = readFixture().find((f) => f.title === 'Sicario')!;
  const scope = page.getByTestId('search-scope');
  const found = page.getByTestId('search-film').filter({ hasText: refused.title });
  const unknown = page.getByTestId('like-unknown');
  await setYear(page, String(new Date().getUTCFullYear() - 16));

  await page.goto('/search');
  await expect(scope).toHaveText(t.search.limited.teen);
  await page.getByLabel(t.search.fieldLabel).fill(refused.title);
  await expect(page.getByTestId('search-empty')).toBeVisible();
  await expect(scope).toHaveText(t.search.limited.teen);
  await page.goto(`/?like=${refused.id}`);
  await expect(unknown).toHaveText(t.tonight.unknownFilm);
  await expect(page.locator('main')).not.toContainText(refused.title);

  await setYear(page, '');
  await page.goto(`/search?q=${refused.title}`);
  await expect(found).toHaveCount(1);
  await expect(scope).toHaveText(t.search.help);
  await page.goto(`/?like=${refused.id}`);
  await expect(page.getByTestId('film-card').first()).toBeVisible();
  await expect(unknown).toHaveCount(0);
});

test('Drama loads its pack and ten ratings earn Drama Explorer on Taste and Stats', async ({ page }) => {
  await startProfile(page);
  await page.goto('/onboarding');
  await page.getByTestId('about-step').getByTestId('about-skip').click();
  const loaded = page.waitForResponse((r) => r.url().endsWith('/api/v1/onboarding?pack=drama'));
  const chip = await choosePack(page, 'drama');
  await expect(chip).toContainText(t.themes.drama.label);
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
  const rows = tasteRows(page);
  await expect(packProgress(page)).toHaveText([t.onboarding.rated(0, 10), t.onboarding.loved(0, 10)]);
  await showAllFilms(page, pack.films.length);
  expect(await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-film-id')))).toEqual(pack.films.map((film) => film.id));
  for (let i = 0; i < 10; i++) {
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
    await ratingOf(rows.nth(i), t.rating.ok).click();
    expect((await saved).ok()).toBe(true);
    if (i === 0) await expect(packProgress(page).first()).toHaveText(t.onboarding.rated(1, 10));
  }
  await expect(page.getByTestId('badge-won')).toHaveText(t.badges.won(t.themes.drama.rated));
  await expect(packProgress(page)).toHaveText([t.onboarding.rated(10, 10), t.onboarding.loved(0, 10)]);
  await expect(page.getByTestId('progress')).toHaveText(`10 ${t.onboarding.total(10)}`);
  await page.getByTestId('pack-default').click();
  await expect(rows).toHaveCount(6);
  await expect(page.getByTestId('badge-won')).toHaveCount(0);
  await expect(page.getByTestId('pack-default')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/stats');
  const badge = page.getByTestId('badge').and(page.locator('[data-badge="drama:rated"]'));
  await expect(badge).toHaveAttribute('data-earned', 'true');
  await expect(badge.getByTestId('badge-progress')).toHaveText(t.badges.progress(10, 10));
  await expect(page.getByTestId('stats-film-ratings').locator('[data-level="ok"]')).toContainText(t.stats.levelCount(10, 100));
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the packs wrap on a 390 px phone, and All packs opens every one in place, ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openIn(page, colorScheme);
    await openTaste(page);
    const { themes } = (await (await page.request.get('/api/v1/onboarding')).json()) as { themes: { id: string; pack: boolean }[] };
    const packs = themes.filter((th) => th.pack).map((th) => th.id);
    expect(packs.length).toBeGreaterThan(3);
    await openPacks(page);
    await expect(page.getByRole('group', { name: `${t.onboarding.packLabel} ${t.onboarding.wellKnown}`, exact: true })).toBeVisible();
    const chips = page.getByTestId('theme-chip');
    const expectWrapped = async () => {
      expect(await page.getByTestId('pack-chips').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    };
    await expect(chips).toHaveCount(3);
    await expectWrapped();
    await page.getByTestId('all-packs').click();
    await expect(chips).toHaveCount(packs.length);
    expect(await chips.evaluateAll((els) => els.map((el) => el.getAttribute('data-theme')))).toEqual(packs);
    await expectWrapped();
    // The chosen pack stays in sight when the list closes again.
    await chips.last().click();
    await page.getByTestId('all-packs').click();
    await expect(chips).toHaveCount(4);
    await expect(chips.last()).toHaveAttribute('aria-pressed', 'true');
    // The button over the films says which pack they are from.
    await expect(page.getByTestId('packs-toggle')).toContainText((await chips.last().locator('span').first().textContent())!);
  });
}
