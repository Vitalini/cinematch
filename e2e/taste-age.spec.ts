import { expect, test, type Page, type Route } from '@playwright/test';
import { choosePack, openPacks, openTaste, packProgress, ratingOf, showAllFilms, tasteRows } from './taste.ts';
import { t } from '../src/i18n/index.ts';
import { readFixture } from '../src/db/load-fixture.ts';
import { searchRow } from './lists.ts';
import { askMood, titlesOf } from './pick-helpers.ts';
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

const yearAt = (age: number) => String(new Date().getUTCFullYear() - age);
const tab = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click();
/** Saves the About you form by the links of the app: only the save itself can load a page again. */
async function saveAbout(page: Page, year?: string) {
  await tab(page, t.nav.you);
  await page.getByTestId('you-about').click();
  if (year != null) await page.getByTestId('about-year-input').fill(year);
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
  const { people } = (await (await page.request.get('/api/v1/search?q=villeneuve')).json()) as { people: { id: string }[] };
  await page.goto(`/search?person=${people[0]!.id}`);
  await expect(page.getByTestId('search-film').first()).toBeVisible();
  await expect(scope).toHaveText(t.search.limited.teen);

  await setYear(page, '');
  await page.goto(`/search?q=${refused.title}`);
  await expect(found).toHaveCount(1);
  await expect(scope).toHaveText(t.search.help);
  await page.goto(`/?like=${refused.id}`);
  await expect(page.getByTestId('film-card').first()).toBeVisible();
  await expect(unknown).toHaveCount(0);
});

test('a rated film that the age rule refuses leaves Taste with its rating, also after a change of the pack', async ({ page }) => {
  const refused = readFixture().find((f) => f.title === 'Sicario')!;
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: refused.id, kind: 'love' } })).ok()).toBe(true);
  expect((await page.request.patch('/api/v1/profile', { data: { birthYear: Number(yearAt(16)) } })).ok()).toBe(true);
  await page.goto('/onboarding');
  const film = tasteRows(page).filter({ hasText: refused.title });
  await page.getByTestId('show-more').click();
  await ratingOf(film, t.rating.loved).click();
  await expect(film).toHaveCount(0);
  await choosePack(page, 'drama');
  await expect(page.locator('.taste-rows')).toHaveAttribute('aria-busy', 'false');
  await page.getByTestId('pack-default').click();
  await page.getByTestId('show-more').click();
  await expect.poll(() => tasteRows(page).count()).toBeGreaterThan(6);
  await expect(film).toHaveCount(0);
});

test('a new year of birth leaves neither the last request nor the recent searches', async ({ page }) => {
  const refused = readFixture().find((f) => f.title === 'Sicario')!;
  const folded = page.getByTestId('folded-name');
  await startProfile(page);
  await page.goto('/search');
  await page.getByLabel(t.search.fieldLabel).fill(refused.title);
  await expect(searchRow(page, refused.title)).toBeVisible();
  await page.getByTestId('search-like').click();
  await expect(folded).toContainText(refused.title);
  await expect(page.getByTestId('film-card').first()).toBeVisible();
  await saveAbout(page, yearAt(16));

  await tab(page, t.nav.search);
  await expect(page.getByTestId('search-scope')).toHaveText(t.search.limited.teen);
  await expect.soft(page.getByTestId('recent-searches')).toHaveCount(0);
  await tab(page, t.nav.tonight);
  await expect(page.locator('[data-mood="cozy"]')).toBeVisible();
  await expect(folded).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(refused.title);
});

test('a new year of birth in one tab loads the other tabs in full: the old request, its seed and the old searches are gone', async ({ page, context }) => {
  const refused = readFixture().find((f) => f.title === 'Sicario')!;
  await startProfile(page);
  await page.goto('/search');
  await page.getByLabel(t.search.fieldLabel).fill(refused.title);
  await page.getByLabel(t.search.fieldLabel).press('Enter');
  await page.getByTestId('search-like').click();
  await expect(page.getByTestId('folded-name')).toContainText(refused.title);
  await expect(page.getByTestId('film-card').first()).toBeVisible();
  const lists = await context.newPage();
  await lists.goto('/list');
  await lists.evaluate(() => Object.assign(window, { old: true }));
  const other = await context.newPage();
  await setYear(other, yearAt(16));

  await expect(page.getByTestId('like-unknown')).toHaveText(t.tonight.unknownFilm);
  await expect(page.locator('main')).not.toContainText(refused.title);
  await tab(page, t.nav.search);
  await expect(page.getByTestId('search-scope')).toHaveText(t.search.limited.teen);
  await expect(page.getByTestId('recent-searches')).toHaveCount(0);
  await tab(page, t.nav.tonight);
  await expect(page.getByTestId('folded-name')).toHaveCount(0);
  expect(await lists.evaluate(() => 'old' in window)).toBe(false);
});

test('with the storage blocked, a new year of birth still leaves nothing of the old one', async ({ page }) => {
  const refused = readFixture().find((f) => f.title === 'Sicario')!;
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('blocked');
      },
    }),
  );
  await startProfile(page);
  await page.goto(`/?like=${refused.id}`);
  await expect(page.getByTestId('folded-name')).toContainText(refused.title);
  await saveAbout(page, yearAt(16));
  await tab(page, t.nav.tonight);
  await expect(page.locator('[data-mood="cozy"]')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(refused.title);
});

test('after a lost answer to the first form, the page holds only films of the stored child’s year', async ({ page }) => {
  await page.goto('/onboarding');
  await page.getByTestId('about-year-input').fill(yearAt(8));
  await page.route('**/api/v1/profile', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    // The first answer of a new browser only asks for a profile: the lost one is that of the save.
    const response = await route.fetch();
    return response.ok() ? route.abort() : route.fulfill({ response });
  });
  await page.getByTestId('about-continue').click();
  await expect(page.getByTestId('about-status')).toHaveText(t.aboutYou.failed);
  await expect(page.getByTestId('about-year-input')).toHaveValue(yearAt(8));
  await page.getByTestId('about-skip').click();
  await expect(page).toHaveURL(/\/you$/);
  await tab(page, t.nav.taste);
  const offered = ((await (await page.request.get('/api/v1/onboarding')).json()) as { films: { id: string }[] }).films.slice(0, 6).map((f) => f.id);
  await expect(tasteRows(page)).toHaveCount(offered.length);
  expect(await tasteRows(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-film-id')))).toEqual(offered);
});

for (const [answer, lose] of [
  ['was lost', (route: Route) => route.abort()],
  ['was an error', (route: Route) => route.fulfill({ status: 502, body: '' })],
] as const)
  test(`a stored year of birth whose answer ${answer} takes the searches and the kept pages too`, async ({ page }) => {
    const refused = readFixture().find((f) => f.title === 'Sicario')!;
    await startProfile(page);
    expect((await page.request.post('/api/v1/reactions', { data: { filmId: refused.id, kind: 'love' } })).ok()).toBe(true);
    await page.goto(`/search?q=${refused.title}`);
    await expect(searchRow(page, refused.title)).toBeVisible();
    await page.goto('/search');
    await expect(page.getByTestId('recent-searches')).toContainText(refused.title);
    await page.getByTestId('loved-films').getByRole('link', { name: t.search.filmsLike(refused.title, refused.year) }).click();
    await expect(page.getByTestId('folded-name')).toContainText(refused.title);
    await tab(page, t.nav.you);
    await page.getByTestId('you-about').click();
    await page.getByTestId('about-year-input').fill(yearAt(16));
    await page.route('**/api/v1/profile', async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      await route.fetch();
      await lose(route);
    });
    await page.getByTestId('about-continue').click();
    await expect(page.getByTestId('about-status')).toHaveText(t.aboutYou.failed);
    await tab(page, t.nav.search);
    await expect(page.getByTestId('search-scope')).toHaveText(t.search.limited.teen);
    await expect.soft(page.getByTestId('recent-searches')).toHaveCount(0);
    for (const address of [/about=edit/, /\/you$/, /\?like=/]) {
      await page.goBack();
      await expect(page).toHaveURL(address);
    }
    await expect(page.getByTestId('like-unknown')).toHaveText(t.tonight.unknownFilm);
    await expect(page.locator('main')).not.toContainText(refused.title);
  });

test('after a new year of birth, Back to a search does not take it up again', async ({ page }) => {
  await startProfile(page);
  await page.goto('/search?q=sicario');
  await expect(searchRow(page, 'Sicario')).toBeVisible();
  await saveAbout(page, yearAt(16));
  await page.goBack();
  await expect(page).toHaveURL(/\/you$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByTestId('search-scope')).toHaveText(t.search.limited.teen);
  await expect(page.getByLabel(t.search.fieldLabel)).toHaveValue('');
  await expect(page.locator('main')).not.toContainText(/sicario/i);
  await page.goto('/search');
  await expect(page.getByTestId('search-scope')).toHaveText(t.search.limited.teen);
  await expect(page.getByTestId('recent-searches')).toHaveCount(0);
});

test('when a loved film fails after a saved year, the form starts afresh and lists no film of the old one', async ({ page }) => {
  await startProfile(page);
  await page.goto('/onboarding?about=edit');
  const results = page.getByTestId('about-films').getByTestId('about-film-add');
  await page.getByTestId('about-more').click();
  await page.getByTestId('about-film-search').fill('sicario');
  await results.first().click();
  await page.getByTestId('about-year-input').fill(yearAt(16));
  await page.route('**/api/v1/reactions', (route) => route.abort());
  await page.getByTestId('about-continue').click();
  await expect(page.getByTestId('about-status')).toHaveText(t.aboutYou.filmsFailed);
  await expect(page.getByTestId('about-year-input')).toHaveValue(yearAt(16));
  await expect(page.getByTestId('about-film-search')).toHaveValue('');
  await expect(page.getByTestId('about-film')).toHaveCount(0);
  await expect(results).toHaveCount(0);
});

test('after a new year of birth, Back shows no page of the old one', async ({ page }) => {
  const refused = readFixture().find((f) => f.title === 'Sicario')!;
  const loved = page.getByTestId('loved-films');
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: refused.id, kind: 'love' } })).ok()).toBe(true);
  await page.goto('/search');
  await loved.getByRole('link', { name: t.search.filmsLike(refused.title, refused.year) }).click();
  await expect(page.getByTestId('folded-name')).toContainText(refused.title);
  await saveAbout(page, yearAt(16));

  await page.goBack();
  await expect(page).toHaveURL(/\/you$/);
  await page.goBack();
  await expect(page).toHaveURL(/\?like=/);
  await expect.soft(page.getByTestId('like-unknown')).toHaveText(t.tonight.unknownFilm);
  await expect.soft(page.locator('main')).not.toContainText(refused.title);
  await page.goBack();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByTestId('search-scope')).toHaveText(t.search.limited.teen);
  await expect(loved).toHaveCount(0);
});

test('a save with the same year keeps the last request and the recent searches', async ({ page }) => {
  await startProfile(page);
  expect((await page.request.patch('/api/v1/profile', { data: { birthYear: 1990 } })).ok()).toBe(true);
  await askMood(page);
  await tab(page, t.nav.search);
  await page.getByLabel(t.search.fieldLabel).fill('memento');
  await page.getByLabel(t.search.fieldLabel).press('Enter');
  await expect(searchRow(page, 'Memento')).toBeVisible();
  await saveAbout(page);
  await tab(page, t.nav.search);
  await expect(page.getByTestId('recent-searches')).toContainText('memento');
  await tab(page, t.nav.tonight);
  await expect(page.getByTestId('folded-name')).toHaveText('Cozy');
});

test('when the films do not load after a saved year, Taste shows the error alone, and "Try again" brings the films of the new age', async ({ page }) => {
  const shown = () => tasteRows(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-film-id')));
  const offered = async () => ((await (await page.request.get('/api/v1/onboarding')).json()) as { films: { id: string }[] }).films.slice(0, 6).map((f) => f.id);
  const before = await offered();
  await page.goto('/onboarding');
  await page.getByTestId('about-year-input').fill(yearAt(11));
  await page.route('**/api/v1/onboarding', (route) => route.abort());
  await page.getByTestId('about-continue').click();
  await expect(page.locator('main').getByText(t.onboarding.error)).toBeVisible();
  await expect(tasteRows(page)).toHaveCount(0);
  await page.unroute('**/api/v1/onboarding');
  await page.getByRole('button', { name: t.tonight.retry, exact: true }).click();
  await expect(tasteRows(page)).toHaveCount(6);
  expect(await shown()).toEqual(await offered());
  expect(await shown()).not.toEqual(before);
});

test('Drama loads its pack and ten ratings earn Drama Explorer on Taste and You', async ({ page }) => {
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
  await page.goto('/you');
  const badge = page.getByTestId('badge').and(page.locator('[data-badge="drama:rated"]'));
  await expect(badge).toHaveAttribute('data-earned', 'true');
  await expect(badge.getByTestId('badge-progress')).toHaveText(t.badges.progress(10, 10));
  await page.goto('/stats');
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
