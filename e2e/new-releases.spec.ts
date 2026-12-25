import { expect, test, type Page, type Route } from '@playwright/test';
import { EMPTY_ABOUT } from '../src/server/about-answers.ts';
import { t } from '../src/i18n/index.ts';
import type { ProfileReleaseList } from '../src/server/releases.ts';
import { faint } from './contrast.ts';
import { listRow, openRow } from './lists.ts';
import { askMood, pickCards } from './pick-helpers.ts';
import { inTheme, openIn, type Theme } from './theme.ts';

const PERSONAL = '**/api/v1/profile/fresh?**';
const DAY = 86_400_000;
const LAPTOP = { width: 1440, height: 900 };

const shelf = (page: Page) => page.getByTestId('release-shelf');
const rows = (page: Page) => shelf(page).getByTestId('release-row');
const row = (page: Page, title: string) => rows(page).filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) });
const strip = (page: Page) => page.getByTestId('release-strip');
const titles = (page: Page) => rows(page).locator('h3').allTextContents();

/** Opens Tonight and waits for the rows. */
async function openTonight(page: Page) {
  await page.goto('/');
  await expect(rows(page).first()).toBeVisible();
}

/** Answers for the profile of this browser, before a page of it opens. */
async function answerProfile(page: Page, data: object) {
  expect((await page.request.patch('/api/v1/profile', { data })).ok()).toBe(true);
}

/** Changes the list the server sends, before the page reads it. */
async function editList(page: Page, edit: (list: ProfileReleaseList) => void) {
  await page.unroute(PERSONAL);
  await page.route(PERSONAL, async (route: Route) => {
    const response = await route.fetch();
    const list = (await response.json()) as ProfileReleaseList;
    edit(list);
    await route.fulfill({ response, json: list });
  });
}

/** Puts these films of the list, and no other, on the shelf. */
const first = (page: Page, ...wanted: string[]) =>
  editList(page, (list) => {
    list.items = wanted.map((title) => list.items.find((f) => f.title === title)!);
  });

/** A first visit 10 days ago, before any page opens. A later page of the test keeps what is stored. */
async function visitedBefore(page: Page) {
  const at = Date.now() - 10 * DAY;
  await page.addInitScript((at) => {
    if (!localStorage.getItem('cinematch.visits')) localStorage.setItem('cinematch.visits', JSON.stringify({ start: at, before: null, used: at }));
  }, at);
  return at;
}

/** The first `n` films joined two days ago and the rest long before; one more film can join later. */
const joined = (page: Page, n: number, later = 0) =>
  editList(page, (list) => {
    list.items.forEach((f, i) => {
      const daysAgo = i < n ? 2 : i < n + later ? 1 : 30;
      f.listedAt = new Date(Math.floor(Date.now() / DAY) * DAY - daysAgo * DAY).toISOString();
    });
  });

const settled = (page: Page) => page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));

/** The sum of the layout shifts that moved something inside these elements. */
const shiftInside = (page: Page, selector: string) =>
  page.evaluate(async (selector) => {
    type Shift = PerformanceEntry & { value: number; sources?: Array<{ node?: Node | null }> };
    const entries: Shift[] = [];
    const observer = new PerformanceObserver((list) => entries.push(...(list.getEntries() as Shift[])));
    observer.observe({ type: 'layout-shift', buffered: true });
    await new Promise((r) => setTimeout(r, 100));
    observer.disconnect();
    const parts = [...document.querySelectorAll(selector)];
    return entries.filter((e) => e.sources?.some((s) => s.node && parts.some((p) => p.contains(s.node!)))).reduce((sum, e) => sum + e.value, 0);
  }, selector);

test('the shelf shows three films, opens each in place and claims no channel without evidence', async ({ page }) => {
  await openTonight(page);
  await expect(shelf(page).getByRole('heading', { level: 2, name: t.releases.title })).toBeVisible();
  await expect(shelf(page)).toContainText(t.releases.lead);
  await expect(page.getByTestId('releases-as-of')).toContainText(t.releases.asOf(new Date().toISOString().slice(0, 10)));
  expect(await titles(page)).toEqual(['Arrival', 'The Lantern Ferry', 'The Orchard Below']);
  await expect(row(page, 'Arrival').locator('.film-row-meta')).toContainText(/Released.*Cinema.release.*Sci-fi/);
  await expect(page.getByTestId('releases-all')).toHaveAttribute('href', '/new-releases');
  await expect(page.getByTestId('releases-soon')).toHaveAttribute('href', '/new-releases?view=soon');

  // A catalogue film opens its card's detail; a second tap closes it.
  const arrival = row(page, 'Arrival');
  await openRow(arrival);
  await expect(arrival.locator('.film-row-open')).toHaveAttribute('aria-expanded', 'true');
  await expect(arrival.getByRole('button', { name: t.actions.watchlist })).toBeVisible();
  await openRow(arrival);
  await expect(arrival.getByRole('button', { name: t.actions.watchlist })).toHaveCount(0);

  // A streaming film without a card: the facts of the list, no cinema mark, no reaction.
  const ferry = row(page, 'The Lantern Ferry');
  await openRow(ferry);
  await expect(ferry).toContainText('Norway · Streaming · Wikidata');
  await expect(ferry).toContainText(t.card.minutes(108));
  await expect(ferry.getByRole('link', { name: t.card.wikipediaLink('The Lantern Ferry') })).toHaveAttribute('href', /wikipedia\.org/);
  await expect(ferry).not.toContainText(t.releases.channels.cinema);
  await expect(ferry.getByRole('button')).toHaveCount(1);
  await openRow(ferry);
  await expect(ferry.locator('dl')).toHaveCount(0);
});

test('a film whose sources state no channel has no mark in its row, and its panel says so', async ({ page }) => {
  await first(page, 'A Clock for Marguerite', 'The Paper Observatory');
  await openTonight(page);
  for (const [title, missing] of [['A Clock for Marguerite', t.releases.runtime], ['The Paper Observatory', t.releases.genre]] as const) {
    const film = row(page, title);
    await expect(film.locator('.film-row-meta')).not.toContainText(/cinema|streaming|television|video|channel/i);
    await openRow(film);
    await expect(film).toContainText(t.releases.noChannel);
    await expect(film).not.toContainText(/Cinema.release/);
    // What no source states has no label either.
    await expect(film.locator('dt').filter({ hasText: missing })).toHaveCount(0);
    await expect(film.getByRole('button')).toHaveCount(1);
  }
});

test('"Add to list" saves a catalogue film on My list', async ({ page }) => {
  await openTonight(page);
  await openRow(row(page, 'Arrival'));
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await row(page, 'Arrival').getByRole('button', { name: t.actions.watchlist }).click();
  expect((await saved).ok()).toBe(true);
  await expect(row(page, 'Arrival').getByRole('button', { name: t.actions.onList })).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/list');
  await expect(listRow(page, 'watchlist', 'Arrival')).toBeVisible();
});

test('the strip counts the films since the visit before, and after Close only a later one', async ({ page }) => {
  const before = await visitedBefore(page);
  await joined(page, 3);
  await openTonight(page);
  await expect(strip(page)).toContainText(t.releases.newFilms(3, before));
  await expect(rows(page).getByText(t.releases.fresh, { exact: true })).toHaveCount(3);
  await settled(page);
  expect(await shiftInside(page, '.hero, .ask-notes, .mood, .release-shelf')).toBe(0);
  await strip(page).getByRole('button', { name: t.releases.show }).click();
  await expect(shelf(page).getByRole('heading', { level: 2 })).toBeFocused();
  await expect(shelf(page).getByRole('heading', { level: 2 })).toBeInViewport();

  await page.reload();
  await expect(strip(page)).toContainText(t.releases.newFilms(3, before));
  await strip(page).getByRole('button', { name: t.releases.close, exact: true }).click();
  await expect(strip(page)).toHaveCount(0);
  await expect(page.locator('#tonight-title')).toBeFocused();
  await page.reload();
  await expect(rows(page).getByText(t.releases.fresh, { exact: true })).toHaveCount(3);
  await expect(strip(page)).toHaveCount(0);

  await joined(page, 3, 1);
  await page.reload();
  await expect(strip(page)).toContainText(t.releases.newFilms(1, before));
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(strip(page)).toHaveCount(0);

  await page.goto('/you/data');
  await page.getByTestId('reset').getByRole('button', { name: t.reset.action, exact: true }).click();
  await expect(page.getByTestId('reset').getByRole('alertdialog')).toBeVisible();
  await page.getByTestId('reset').getByRole('button', { name: t.reset.action, exact: true }).click();
  await expect(page.getByTestId('reset')).toContainText(t.reset.done);
  expect(await page.evaluate(() => ['cinematch.visits', 'cinematch.releases-closed'].map((k) => localStorage.getItem(k)))).toEqual([null, null]);
});

test('a first visit has no strip and no mark', async ({ page }) => {
  await openTonight(page);
  await expect(strip(page)).toHaveCount(0);
  await expect(rows(page).getByText(t.releases.fresh, { exact: true })).toHaveCount(0);
});

test('a viewer under 18 sees only films with a suitable age rating and no "Coming soon"', async ({ page }) => {
  await answerProfile(page, { birthYear: new Date().getUTCFullYear() - 15 });
  await openTonight(page);
  // Only the three catalogue films have an age rating, and a 15-year-old may see each of them.
  expect(await titles(page)).toEqual(['Arrival', 'Paddington 2', 'Perfect Days']);
  await expect(page.getByTestId('releases-rated-only')).toHaveText(t.releases.ratedOnly);
  await expect(page.getByTestId('releases-all')).toBeVisible();
  await expect(page.getByTestId('releases-soon')).toHaveCount(0);
});

test('with the answer "Kids" no unsuitable film is ever on the page, however late the profile is', async ({ page }) => {
  await answerProfile(page, { about: { ...EMPTY_ABOUT, watchWith: ['kids'] } });
  await page.route('**/api/v1/profile', async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await page.addInitScript(() => {
    const seen = ((window as unknown as { seen: string[] }).seen = []) as string[];
    new MutationObserver(() => document.querySelectorAll('[data-testid="release-row"] h3').forEach((h) => seen.push(h.textContent!))).observe(document, { childList: true, subtree: true });
  });
  await openTonight(page);
  await expect(page.getByTestId('releases-rated-only')).toBeVisible();
  await expect(page.getByTestId('releases-soon')).toHaveCount(0);
  const seen = await page.evaluate(() => [...new Set((window as unknown as { seen: string[] }).seen)]);
  expect(seen).toEqual(['Paddington 2']);
});

test('a late answer for other company never shows, and Back keeps the company of the shelf', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(PERSONAL, async (route) => {
    if (!route.request().url().includes('company=')) await held;
    // The page gave up on the first request, so its answer may have nowhere to go.
    await route.continue().catch(() => {});
  });
  const asked = page.waitForRequest(PERSONAL);
  await page.goto('/');
  await asked;
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: t.company.kids, exact: true }).check();
  await expect.poll(() => titles(page)).toEqual(['Paddington 2']);
  release();
  await settled(page);
  expect(await titles(page)).toEqual(['Paddington 2']);
  await expect(page.getByTestId('releases-all')).toHaveAttribute('href', '/new-releases?company=kids');
  await page.unroute(PERSONAL);

  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(pickCards(page).first()).toBeVisible();
  await page.getByRole('navigation').last().getByRole('link', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\/search/);
  await page.goBack();
  await expect.poll(() => titles(page)).toEqual(['Paddington 2']);
});

test('a failed load says so and leaves the picks alone; no answer comes from the public list', async ({ page }) => {
  const open: string[] = [];
  page.on('request', (r) => new URL(r.url()).pathname === '/api/public/v1/fresh' && open.push(r.url()));
  await page.route(PERSONAL, (route) => route.fulfill({ status: 500, json: { error: { code: 'internal', message: 'x' } } }));
  await page.goto('/');
  await expect(page.getByTestId('releases-error')).toBeVisible();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(pickCards(page)).toHaveCount(5);
  await page.unroute(PERSONAL);
  await page.getByTestId('releases-error').getByRole('button', { name: t.tonight.retry }).click();
  await expect(rows(page)).toHaveCount(3);
  expect(open).toEqual([]);
});

test('never filled, old, and no match are three different states', async ({ page }) => {
  await visitedBefore(page);
  await editList(page, (list) => Object.assign(list, { asOf: null, items: [], empty: 'never-filled' }));
  const answer = page.waitForResponse(PERSONAL);
  await page.goto('/');
  await answer;
  await expect(shelf(page)).toHaveCount(0);
  await expect(strip(page)).toHaveCount(0);

  const day = new Date(Date.now() - 3 * DAY).toISOString().slice(0, 10);
  await editList(page, (list) => Object.assign(list, { asOf: day, stale: true }));
  await openTonight(page);
  await expect(page.getByTestId('releases-as-of')).toHaveText(t.releases.stale(day));

  await editList(page, (list) => Object.assign(list, { items: [], empty: 'no-match' }));
  await page.goto('/');
  await expect(page.getByTestId('releases-empty')).toHaveText(t.releases.noMatch);
  await expect(page.getByTestId('releases-all')).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test.describe(`in the ${theme} theme`, () => {
    inTheme(theme);

    test('the way to the shelf stands in the first screen of a mood answer and moves no pick', async ({ page }) => {
      await askMood(page);
      const entry = page.getByTestId('release-entry');
      await expect(rows(page)).toHaveCount(3);
      await settled(page);
      const bar = (await page.getByRole('navigation').last().boundingBox())!.y;
      const box = (await entry.boundingBox())!;
      expect(await page.evaluate(() => scrollY)).toBe(0);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.y + box.height).toBeLessThanOrEqual(bar);
      // The words name the list, and say nothing of the mood.
      await expect(entry).toHaveText(`${t.releases.title}${t.releases.entry}`);
      const bounds = async () => {
        const card = pickCards(page).first();
        return Promise.all([card.locator('h3'), card.locator('[data-action="watchlist"]'), page.getByTestId('pick-thumbs').first()].map((part) => part.boundingBox()));
      };
      const withEntry = await bounds();
      const [title, add] = withEntry;
      expect(title!.y).toBeLessThanOrEqual(260);
      expect(add!.y + add!.height).toBeLessThanOrEqual(480);
      await entry.evaluate((el) => (el.style.display = 'none'));
      expect(await bounds()).toEqual(withEntry);
      await entry.evaluate((el) => (el.style.display = ''));
      await entry.click();
      await expect(shelf(page).getByRole('heading', { level: 2 })).toBeFocused();
      await expect(shelf(page).getByRole('heading', { level: 2 })).toBeInViewport();
    });

    for (const viewport of [{ width: 390, height: 844 }, LAPTOP]) {
      test(`the strip and the shelf read well at ${viewport.width} px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await visitedBefore(page);
        await joined(page, 3);
        await openTonight(page);
        await expect(strip(page)).toBeVisible();
        await settled(page);
        expect(await faint(page, '.hero-tonight')).toEqual([]);
        const [band, title] = await Promise.all([strip(page), page.locator('#tonight-title')].map((l) => l.boundingBox()));
        expect(band!.y + band!.height).toBeLessThanOrEqual(title!.y);
        await openRow(row(page, 'The Lantern Ferry'));
        await shelf(page).evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
        expect(await faint(page, '.release-shelf')).toEqual([]);
      });
    }
  });
}

test('at 320 px nothing scrolls sideways, and each control takes a thumb', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await visitedBefore(page);
  await joined(page, 3);
  const faults = () =>
    page.evaluate(() => [
      ...(document.documentElement.scrollWidth > innerWidth ? ['sideways'] : []),
      ...[...document.querySelectorAll<HTMLElement>('.release-shelf .film-row-meta')].filter((el) => el.scrollWidth > el.clientWidth).map((el) => `cut: ${el.textContent}`),
      ...[...document.querySelectorAll<HTMLElement>('.release-shelf :is(button, a), .release-strip button, .release-entry')].filter((el) => Math.min(el.offsetWidth, el.offsetHeight) < 44).map((el) => `${el.className} ${el.offsetWidth}x${el.offsetHeight}`),
    ]);
  await openTonight(page);
  await expect(strip(page)).toBeVisible();
  for (const title of ['Arrival', 'The Lantern Ferry']) await openRow(row(page, title));
  expect(await faults()).toEqual([]);
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(page.getByTestId('release-entry')).toBeVisible();
  expect(await faults()).toEqual([]);
});

for (const viewport of [{ width: 390, height: 844 }, LAPTOP]) {
  test(`a mood answer decodes at most six pictures at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await askMood(page);
    await expect(rows(page)).toHaveCount(3);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => [...document.images].filter((img) => img.complete && img.naturalWidth > 0).length)).toBeLessThanOrEqual(6);
  });
}

/** Pictures for a person to look at: SHOTS=<folder>. */
if (process.env.SHOTS) {
  for (const theme of ['light', 'dark'] as Theme[]) {
    for (const viewport of [{ width: 390, height: 844 }, LAPTOP]) {
      test(`shots, ${theme}, ${viewport.width}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await openIn(page, theme);
        await visitedBefore(page);
        await joined(page, 3);
        const shot = async (name: string) => {
          await settled(page);
          await page.waitForLoadState('networkidle');
          await page.screenshot({ path: `${process.env.SHOTS}/${name}-${theme}-${viewport.width}.png`, scale: 'css' });
        };
        await openTonight(page);
        await shot('start');
        await openRow(row(page, 'The Lantern Ferry'));
        await shelf(page).evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
        await shot('shelf');
        await page.evaluate(() => scrollTo(0, 0));
        await page.getByRole('button', { name: /^Cozy/ }).click();
        await expect(pickCards(page)).toHaveCount(5);
        await shot('answer');
      });
    }
  }
}
