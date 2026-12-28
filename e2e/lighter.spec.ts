import { expect, test, type Locator, type Page } from '@playwright/test';
import { shownGenre } from '../src/components/film-label.ts';
import { genreLabel, t } from '../src/i18n/index.ts';
import type { FilmView } from '../src/server/films.ts';
import { faint } from './contrast.ts';
import { openDetail, pickCards as cards, pickTitles, showPick, titlesOf as titles } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openTaste } from './taste.ts';
import { inTheme } from './theme.ts';

const change = (page: Page) => page.getByTestId('request-change');

/** Asks for a mood, through "Change" when the chooser is folded, and waits for its cards. */
async function mood(page: Page, id: 'cozy' | 'feel_good' | 'calm_beautiful') {
  if (await change(page).isVisible()) await change(page).click();
  const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
  await page.getByRole('button', { name: t.moods[id].label, exact: false }).click();
  const answer = await response;
  expect(answer.ok()).toBe(true);
  const data = await answer.json() as { items: { film: FilmView }[] };
  await expect(pickTitles(page)).toHaveText(data.items.map(({ film }) => film.title));
  await expect(cards(page)).toHaveCount(5);
  return data;
}

test.beforeEach(() => test.setTimeout(30_000));

/** The y of an element's bottom edge on the screen. */
const bottom = async (l: Locator) => { const b = (await l.boundingBox())!; return b.y + b.height; };

/** How many of the twelve moods end above the tab bar; the field and the limits always do. */
async function moodsAboveTheBar(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const tiles = page.locator('.mood');
  await expect(tiles).toHaveCount(12);
  const tabBar = (await page.getByRole('navigation').last().boundingBox())!.y;
  for (const part of [page.getByLabel(t.tonight.textLabel), page.getByTestId('limits-line'), page.getByTestId('filters-toggle')]) {
    await expect(part).toBeVisible();
    expect(await bottom(part)).toBeLessThanOrEqual(tabBar);
  }
  expect(await page.evaluate(() => scrollY)).toBe(0);
  let above = 0;
  for (const tile of await tiles.all()) {
    expect((await tile.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    if (await bottom(tile) <= tabBar) above++;
  }
  return above;
}

test('the first phone screen of a new visitor holds the field, the limits, the invitation and ten moods', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('first-run')).toBeVisible();
  expect((await page.getByTestId('first-run').boundingBox())!.height).toBeLessThanOrEqual(48);
  expect(await moodsAboveTheBar(page)).toBeGreaterThanOrEqual(10);
  // The last row is one short scroll away, clear of the bar.
  await page.locator('.mood').last().scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  expect(await bottom(page.locator('.mood').last())).toBeLessThanOrEqual((await page.getByRole('navigation').last().boundingBox())!.y);
});

test('with a rated profile all twelve moods stand above the tab bar of a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startProfile(page);
  for (const filmId of ['Q190525', 'Q20382729']) await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'love' } });
  await page.goto('/');
  await expect(page.getByText(/^Tuned by 2 films/)).toBeVisible();
  expect(await moodsAboveTheBar(page)).toBe(12);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 740 }]) {
  test(`a company from the About you answers takes no room from the moods at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const start = async () => {
      const profile = page.waitForResponse((r) => r.url().endsWith('/api/v1/profile'));
      await page.goto('/');
      await profile;
    };
    await startProfile(page);
    for (const filmId of ['Q190525', 'Q20382729']) await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'love' } });
    await start();
    await expect(page.getByText(/^Tuned by 2 films/)).toBeVisible();
    const without = await moodsAboveTheBar(page);
    if (viewport.width === 390) expect(without).toBe(12);
    expect((await page.request.patch('/api/v1/profile', { data: { about: { watchWith: ['kids'], lovedGenres: [], neverGenres: [], eras: [], intensity: null } } })).ok()).toBe(true);
    await start();
    await expect(page.getByTestId('limits-line')).toHaveText(`${t.company.kids} · ${t.runtime.any}`);
    expect(await moodsAboveTheBar(page)).toBe(without);
    // The line that says where the company comes from stands under the company.
    await expect(page.getByTestId('company-preset')).toBeHidden();
    await page.getByTestId('filters-toggle').click();
    await expect(page.getByTestId('company-preset')).toBeVisible();
  });
}

test('on a phone the ratings of the first film are above the dock, and no bar covers a row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const rows = await openTaste(page);
  await page.evaluate(() => document.fonts.ready);
  const dock = (await page.getByRole('navigation').last().boundingBox())!.y;
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(await bottom(rows.first().getByTestId('rating-choice'))).toBeLessThanOrEqual(dock);
  await expect(page.getByTestId('onboarding-continue')).toBeInViewport({ ratio: 1 });
  // Only the header and the dock stay in place, so a row brought into view stands free of any other bar.
  await expect(page.locator('.sticky-actions')).toHaveCount(0);
  for (const row of await rows.all()) {
    await row.getByRole('radio').first().focus();
    expect(await bottom(row.getByTestId('rating-choice'))).toBeLessThanOrEqual(dock);
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [viewport, row] of [[{ width: 390, height: 844 }, 2], [{ width: 1440, height: 900 }, 3]] as const) {
    test.describe(`Taste, ${colorScheme}, ${viewport.width} px`, () => {
      inTheme(colorScheme);
      test.use({ viewport, deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

      test('every word on a scene has a contrast of 4.5:1 on the pixels behind it', async ({ page }) => {
        const rows = await openTaste(page);
        await rows.first().getByRole('radio', { name: t.rating.loved, exact: true }).click();
        await page.evaluate(() => document.fonts.ready);
        await expect(rows.nth(row - 1).locator('img')).toHaveJSProperty('complete', true);
        expect(await faint(page, `.taste-rows > li:nth-child(${row}) .scene-row`)).toEqual([]);
      });
    });
  }
}

test.describe('an answer of one film on a laptop, light', () => {
  inTheme('light');
  test.use({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

  test('the line that offers the limits has a contrast of 4.5:1 on the pixels behind it', async ({ page }) => {
    await page.route('**/api/v1/recommend', async (route) => {
      const response = await route.fetch();
      const body = await response.json() as { items: unknown[] };
      await route.fulfill({ response, json: { ...body, items: body.items.slice(0, 1) } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: /^Cozy/ }).click();
    await expect(page.getByTestId('short-set')).toBeVisible();
    await expect(cards(page).locator('.card-scene img').first()).toHaveJSProperty('complete', true);
    expect(await faint(page, 'body')).toEqual([]);
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 1680, height: 1050 }, { width: 1920, height: 1080 }, { width: 2560, height: 1440 }]) {
    test.describe(`the start, ${colorScheme}, ${viewport.width} px`, () => {
      inTheme(colorScheme);
      test.use({ viewport, deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

      test('every word over the theatre has a contrast of 4.5:1 on the pixels behind it', async ({ page }) => {
        await page.goto('/');
        await page.evaluate(() => document.fonts.ready);
        await expect.poll(() => page.locator('.theatre img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
        expect(await faint(page, '.theatre')).toEqual([]);
      });
    });
  }
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`the open limits, ${colorScheme}`, () => {
    inTheme(colorScheme);
    // Tall enough for the whole page, since only the words in view are read.
    test.use({ viewport: { width: 1440, height: 1600 }, deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

    test('every word of the page has a contrast of 4.5:1, with the taste note and the button that is off', async ({ page }) => {
      const rows = await openTaste(page);
      await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.ok()),
        rows.first().getByRole('radio', { name: t.rating.loved, exact: true }).click(),
      ]);
      await page.goto('/');
      await page.getByTestId('filters-toggle').click();
      await expect(page.getByTestId('taste')).toBeVisible();
      await expect(page.getByRole('button', { name: t.tonight.textSubmit })).toBeDisabled();
      await expect(page.getByTestId('taste')).toBeInViewport({ ratio: 1 });
      await page.evaluate(() => document.fonts.ready);
      expect(await faint(page, 'main')).toEqual([]);
    });
  });
}

test('a mood folds the request over the picks, and Change opens it again with the mood in focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await mood(page, 'cozy');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole('heading', { name: t.tonight.resultsTitle(5), exact: true })).toBeFocused();
  await expect(page.getByTestId('picks-status')).toHaveText(t.tonight.arrived(5, t.tonight.forSubject(t.moods.cozy.label)));
  const first = cards(page).first();
  const top = (await first.boundingBox())!.y;
  console.log(`first card top: ${top}`);
  expect(top).toBeLessThanOrEqual(200);
  for (const part of [first.getByRole('heading', { level: 3 }), first.getByTestId('film-why'), first.locator('[data-action="watchlist"]')]) await expect(part).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.mood-grid')).toBeHidden();
  await expect(page.getByTestId('folded-name')).toHaveText(t.moods.cozy.label);

  // The line stands at the top of the page and leaves with it.
  const line = page.getByTestId('folded-request');
  expect((await line.boundingBox())!.y).toBe(0);
  await page.evaluate(() => scrollTo(0, 400));
  await expect(line).not.toBeInViewport();

  await change(page).click();
  const cozy = page.locator('[data-mood="cozy"]');
  await expect(cozy).toBeVisible();
  await expect(cozy).toBeFocused();
  await expect(cozy).toHaveAttribute('aria-pressed', 'true');
  await expect(cozy).toBeInViewport({ ratio: 1 });
});

/** The head of a person in the picture of the open film, on a phone 390 px wide. */
const CLEAR = { from: 156, to: 238 };
const REQUESTS = [
  ['a mood', '/', t.tonight.changeLabel.mood(t.moods.calm_beautiful.label)],
  ['a typed sentence', '/', t.tonight.changeLabel.text('“something like Arrival but newer and under two hours”')],
  ['a film', '/?like=Q20382729', t.tonight.changeLabel.like('Like Arrival (2016)')],
] as const;
for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    inTheme(theme);
    for (const [kind, address, name] of REQUESTS) {
      test(`on a phone the pill of ${kind} is the way back, on one line, and leaves the middle of the picture free`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(address);
        if (kind === 'a mood') await mood(page, 'calm_beautiful');
        if (kind === 'a typed sentence') {
          await page.getByLabel(t.tonight.textLabel).fill('something like Arrival but newer and under two hours');
          await page.getByRole('button', { name: t.tonight.textSubmit, exact: true }).click();
        }
        await expect(cards(page).first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const pill = page.getByRole('button', { name, exact: true });
        for (let n = 0; n < (await cards(page).count()); n++) {
          if (n) await page.getByTestId('pick-thumbs').getByRole('button').nth(n).click();
          const [left, right] = [(await pill.boundingBox())!, (await page.getByTestId('pick-position').boundingBox())!];
          expect.soft(left.width).toBeLessThanOrEqual(136);
          expect.soft(left.height).toBe(44);
          expect.soft(left.x + left.width).toBeLessThanOrEqual(CLEAR.from);
          expect.soft(right.x, `pick ${n + 1}`).toBeGreaterThanOrEqual(CLEAR.to);
        }
        const words = page.getByTestId('folded-name');
        await expect(words).toHaveCSS('text-overflow', 'ellipsis');
        expect(await words.evaluate((el: HTMLElement) => el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeCloseTo(1, 1);
        await pill.click();
        await expect(page.getByTestId('folded-request')).toHaveCount(0);
      });
    }
  });
}

test('a new limit asks again at once and keeps the mood', async ({ page }) => {
  await page.goto('/');
  await mood(page, 'cozy');
  await change(page).click();
  await page.getByTestId('filters-toggle').click();
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/v1/recommend') && r.method() === 'POST');
  await page.getByRole('radio', { name: t.runtime.upTo(100), exact: true }).check();
  expect((await asked).postDataJSON()).toMatchObject({ moodId: 'cozy', maxRuntimeMin: 100 });
  await expect(page.getByTestId('limits-line')).toHaveText('Solo · up to 100 min');
  await expect(page.locator('[data-mood="cozy"]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('limits-done').click();
  await expect(page.getByTestId('filters-panel')).toBeHidden();
  await expect(page.getByTestId('filters-toggle')).toBeFocused();
});

test('a typed sentence folds in quotation marks and Edit leads back to the field', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel(t.tonight.textLabel).fill('like Arrival');
  await page.getByRole('button', { name: t.tonight.textSubmit, exact: true }).click();
  await expect(page.getByTestId('folded-name')).toHaveText('“like Arrival”');
  await expect(change(page)).toContainText(t.tonight.editText);
  await expect(change(page)).toHaveAccessibleName(t.tonight.changeLabel.text('“like Arrival”'));
  await expect(cards(page).first()).toBeVisible();
  await change(page).click();
  await expect(page.getByLabel(t.tonight.textLabel)).toBeFocused();
  await expect(page.getByLabel(t.tonight.textLabel)).toHaveValue('like Arrival');
});

test('the request comes back after a visit to another screen', async ({ page }) => {
  await page.goto('/');
  await mood(page, 'cozy');
  const before = await titles(page);
  await page.locator('.site-nav').getByRole('link', { name: t.nav.list }).click();
  await expect(page).toHaveURL(/\/list$/);
  await page.locator('.site-nav').getByRole('link', { name: t.nav.tonight }).click();
  await expect(page.getByTestId('folded-name')).toHaveText(t.moods.cozy.label);
  await expect(pickTitles(page)).toHaveText(before);
});

test('a failed request says so in place, with Try again, and a later failure keeps the picks', async ({ page }) => {
  await page.goto('/');
  let fail = true;
  await page.route('**/api/v1/recommend', (route) => (fail ? route.fulfill({ status: 500, json: { error: 'x' } }) : route.continue()));
  const cozy = page.locator('[data-mood="cozy"]');
  await cozy.click();
  const error = page.getByTestId('picks-error');
  await expect(error).toContainText(t.tonight.failed);
  await expect(page.getByTestId('folded-name')).toHaveText(t.moods.cozy.label);
  fail = false;
  await error.getByRole('button', { name: t.tonight.retry }).click();
  await expect(cards(page)).toHaveCount(5);
  await expect(error).toHaveCount(0);
  const good = await titles(page);

  fail = true;
  await change(page).click();
  await page.locator('[data-mood="feel_good"]').click();
  await expect(error).toBeVisible();
  expect(await titles(page)).toEqual(good);
  fail = false;
  await error.getByRole('button', { name: t.tonight.retry }).click();
  await expect(error).toHaveCount(0);
  await expect(pickTitles(page)).not.toHaveText(good);
});

test('a slow answer gets its words after one second and more after eight', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/v1/recommend', async (route) => { await held; await route.continue(); });
  try {
    await page.locator('[data-mood="cozy"]').click();
    const words = page.locator('.card-words');
    await expect(words).toBeAttached();
    await expect(words).toHaveText('');
    await page.clock.runFor(1100);
    await expect(words).toHaveText(t.tonight.loading);
    await page.clock.runFor(7000);
    await expect(words).toHaveText(t.tonight.slow);
    release();
    await page.clock.runFor(1000);
    await expect(cards(page)).toHaveCount(5);
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('five cards show one genre each, with the detail open under a button that closes it', async ({ page }) => {
  await page.goto('/');
  const data = await mood(page, 'cozy');
  await page.evaluate(() => document.fonts.ready);
  for (let i = 0; i < 5; i++) {
    const card = await showPick(page, i);
    const film = data.items[i]!.film;
    const genre = shownGenre(film);
    expect(genre).toBeDefined();
    await expect(card.locator('.card-head .card-facts > span').first()).toHaveText([
      film.year, film.runtimeMin != null && t.card.minutes(film.runtimeMin), genreLabel(genre!),
    ].filter((x) => x != null).join(' · '));
    await expect(card.getByTestId('card-details')).toBeVisible();
    await expect(card.getByTestId('card-more')).toHaveAttribute('aria-expanded', 'true');
  }
  const card = await showPick(page, 0);
  await card.getByTestId('card-more').click();
  await expect(card.getByTestId('card-more')).toHaveAttribute('aria-expanded', 'false');
  await expect(card.getByTestId('card-details')).toBeHidden();
  await openDetail(card);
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
    await (await showPick(page, 1)).getByRole('button', { name: t.actions.notThis, exact: true }).click();
    await expect(cards(page).nth(1).getByTestId('card-replacing')).toHaveText(t.tonight.replacing);
    await expect(cards(page).nth(1)).toHaveAttribute('aria-busy', 'true');
    // The slot keeps its place while the other four stay in reach.
    expect(await titles(page)).toEqual(before);
    for (const film of await page.locator('.pick-thumb:not([aria-current])').all()) await expect(film).toBeEnabled();
    release();
    await expect(pickTitles(page).nth(1)).not.toHaveText(before[1]!);
    await expect(page.getByTestId('card-replacing')).toHaveCount(0);
    await expect(cards(page)).toHaveCount(5);
    const after = await titles(page);
    for (const i of [0, 2, 3, 4]) expect(after[i]).toBe(before[i]);
    await expect(pickTitles(page).nth(1)).toBeFocused();
    await expect(page.getByTestId('inline-message')).toContainText(t.actions.outOfPicks(before[1]!));
    const replacementRequests = requests;
    expect(replacementRequests).toBeGreaterThan(0);
    await page.getByTestId('inline-message').getByRole('button', { name: t.actions.undo, exact: true }).click();
    await expect(pickTitles(page)).toHaveText(before);
    await expect(pickTitles(page).nth(1)).toBeFocused();
    expect(requests).toBe(replacementRequests);
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('a reply for a pick that is not open any more moves no focus, and the status line says it', async ({ page }) => {
  await page.goto('/');
  await mood(page, 'cozy');
  const before = await titles(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/v1/recommend', async (route) => { await held; await route.continue(); });
  try {
    await (await showPick(page, 1)).getByRole('button', { name: t.actions.notThis, exact: true }).click();
    await expect(cards(page).nth(1).getByTestId('card-replacing')).toBeVisible();
    await showPick(page, 2);
    await expect(pickTitles(page).nth(2)).toBeFocused();
    release();
    await expect(page.getByTestId('picks-status')).toHaveText(t.actions.outOfPicks(before[1]!));
    await expect(pickTitles(page).nth(1)).not.toHaveText(before[1]!);
    await expect(cards(page).nth(2)).toBeVisible();
    await expect(pickTitles(page).nth(2)).toBeFocused();
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('the keyboard opens another pick: its title takes the focus and the line above counts it', async ({ page }) => {
  await page.goto('/');
  await mood(page, 'cozy');
  const [, , third] = await titles(page);
  const thumb = page.getByRole('group', { name: t.tonight.yourPicks(5) }).getByRole('button', { name: third!, exact: true });
  await thumb.focus();
  await page.keyboard.press('Enter');
  await expect(pickTitles(page).nth(2)).toBeFocused();
  await expect(thumb).toHaveAttribute('aria-current', 'true');
  await expect(page.getByTestId('pick-position')).toHaveText(t.tonight.position(3, 5));
  await expect(pickTitles(page).nth(2)).toBeInViewport();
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

test('the limits line names the limits and opens them in place', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByTestId('filters-toggle');
  const panel = page.getByTestId('filters-panel');
  await expect(panel).toBeHidden();
  await expect(page.getByTestId('limits-line')).toHaveText('Solo · Any length');
  expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toBeVisible();
  await page.getByRole('radio', { name: t.runtime.upTo(100), exact: true }).check();
  await expect(page.getByTestId('limits-line')).toHaveText('Solo · up to 100 min');
  // The longest line breaks inside its own column on the narrowest phone.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole('radio', { name: t.familiarity.less, exact: true }).check();
  await expect(page.getByTestId('limits-line')).toHaveText('Solo · up to 100 min · less widely known');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('Escape closes "More about this film" and goes back to its button', async ({ page }) => {
  await page.goto('/');
  await mood(page, 'cozy');
  const card = await showPick(page, 0);
  const more = card.getByTestId('card-more');
  await card.getByTestId('card-details').getByRole('radio').first().focus();
  await page.keyboard.press('Escape');
  await expect(card.getByTestId('card-details')).toBeHidden();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(more).toBeFocused();
  await expect(more).toBeInViewport({ ratio: 1 });
  // It only closes: on a closed detail the key does nothing.
  await page.keyboard.press('Escape');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
});

test('Escape closes the limits and goes back to their button', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByTestId('filters-toggle');
  await toggle.press('Enter');
  await page.getByRole('radio', { name: t.runtime.any, exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('filters-panel')).toBeHidden();
  await expect(toggle).toBeFocused();
});

test.describe('laptop', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
  test('the request folds into one line, and the other four films stand to the right of the open one', async ({ page }) => {
    await page.goto('/');
    await mood(page, 'cozy');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.moods')).toBeHidden();
    await expect(page.getByTestId('folded-name')).toHaveText(t.moods.cozy.label);
    await expect(page.getByTestId('folded-request')).toContainText('Solo · Any length');
    const title = (await pickTitles(page).first().boundingBox())!;
    const others = page.locator('.pick-thumb:not([aria-current])');
    await expect(others).toHaveCount(4);
    for (const film of await others.all()) {
      expect((await film.boundingBox())!.x).toBeGreaterThanOrEqual(title.x + title.width);
      await expect(film).toBeInViewport({ ratio: 1 });
    }
  });

  test('all moods fit the viewport without wrapped labels or sideways scroll', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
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

test('More questions hides the last four questions until opened and a saved era reopens it', async ({ page }) => {
  await page.goto('/onboarding');
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'first');
  await expect(page.getByTestId('about-never')).toHaveCount(0);
  await expect(page.getByTestId('about-eras')).toHaveCount(0);
  await expect(page.getByTestId('about-intensity')).toHaveCount(0);
  await expect(page.getByTestId('about-films')).toHaveCount(0);
  await expect(page.getByTestId('about-more')).toContainText(t.aboutYou.moreHint);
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
  await startProfile(page);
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
  await page.getByTestId('about-more').click();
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
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: 'Q20382729', kind: 'seen' } })).ok()).toBe(true);
  await page.route('**/api/v1/profile/lists', () => {});
  await page.goto('/list?view=history');
  await expect(page.getByTestId('state-slow')).toHaveText(t.tonight.slow, { timeout: 8_000 });
  const error = page.getByTestId('lists-error');
  await expect(error).toContainText(t.errors.timeout, { timeout: 10_000 });
  const retry = error.getByRole('button', { name: t.tonight.retry, exact: true });
  await expect(retry).toBeVisible();
  await expect(page.locator('main')).not.toContainText(t.lists.historyEmpty);
  await page.unroute('**/api/v1/profile/lists');
  await retry.click();
  await expect(page.getByTestId('history').getByTestId('list-film')).toHaveCount(1);
  await expect(page.getByTestId('history')).toContainText('Arrival');
  await expect(error).toHaveCount(0);
});
