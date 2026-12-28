import { expect, test, type Page } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { faint } from './contrast.ts';
import { openRow, searchRow } from './lists.ts';
import { settled, shiftInside } from './paint.ts';
import { askMood, openDetail, pickCards, showPick } from './pick-helpers.ts';
import { openIn, type Theme } from './theme.ts';

/** The server with a token. Its services are invented: some in Canada, many in the United States, none elsewhere. */
const KEY = 'cinematch.watch-region';
const watchOf = (page: Page) => page.getByTestId('where-to-watch').filter({ visible: true });
const answerOf = (page: Page) => watchOf(page).getByTestId('watch-answer');
const regionOf = (page: Page) => watchOf(page).getByRole('combobox');
const keep = (page: Page, region: string) => page.addInitScript(([key, value]) => localStorage.getItem(key!) ?? localStorage.setItem(key!, value!), [KEY, region]);
/** The addresses of the services the page asks for. */
const asks = (page: Page) => {
  const urls: string[] = [];
  page.on('request', (r) => void (/\/watch\?/.test(r.url()) && urls.push(r.url())));
  return urls;
};

/** Asks for a mood. The result says for each pick whether the server marks it as a film with services data. */
async function askPicks(page: Page, mood?: string): Promise<boolean[]> {
  const answer = page.waitForResponse('**/api/v1/recommend');
  await askMood(page, mood);
  const { items } = (await (await answer).json()) as { items: Array<{ film: { watch?: true } }> };
  return items.map(({ film }) => film.watch === true);
}

/** Opens the details of the n-th pick with services data, and scrolls to the section as a person does. */
async function openPick(page: Page, picks: boolean[], n = 0) {
  const at = picks.flatMap((has, i) => (has ? [i] : []))[n];
  expect(at, 'a pick with services data').toBeDefined();
  const card = await showPick(page, at!);
  await openDetail(card);
  await watchOf(page).scrollIntoViewIfNeeded();
  return card;
}

for (const [source, settings] of [
  ['language', { locale: 'en-CA', timezoneId: 'Europe/Paris' }],
  ['time zone', { locale: 'en', timezoneId: 'America/Toronto' }],
] as const) {
  test.describe(`a browser that names the region by its ${source}`, () => {
    test.use(settings);
    test('shows the services at once and says where the region comes from; a choice wins and is kept', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const asked = asks(page);
      const stored = () => page.evaluate((key) => localStorage.getItem(key), KEY);
      const picks = await askPicks(page);
      await openPick(page, picks);
      await expect(regionOf(page)).toHaveAccessibleName(t.watch.browserRegion);
      await expect(regionOf(page)).toHaveValue('CA');
      await expect(answerOf(page)).toContainText('Lantern Play');
      expect(await stored()).toBeNull();
      expect(asked.map((url) => new URL(url).host)).toEqual([new URL(page.url()).host]);

      await regionOf(page).selectOption('US');
      await expect(regionOf(page)).toHaveAccessibleName(t.watch.changeRegion);
      await expect(answerOf(page)).toContainText('Invented Channel 1');
      expect(await stored()).toBe('US');
      await page.reload();
      await openPick(page, await askPicks(page));
      await expect(regionOf(page)).toHaveValue('US');
      await expect(regionOf(page)).toHaveAccessibleName(t.watch.changeRegion);
      expect(errors).toEqual([]);
    });
  });
}

test.describe('a browser that names no region', () => {
  test.use({ locale: 'en', timezoneId: 'UTC' });
  test('a person chooses the region once: no request before, then every film shows its services with the credit', async ({ page }) => {
    const asked = asks(page);
    const picks = await askPicks(page);
    await openPick(page, picks);
    await expect(regionOf(page)).toHaveAccessibleName(t.watch.chooseRegion);
    await expect(regionOf(page)).toHaveValue('');
    await expect(answerOf(page)).toHaveCount(0);
    expect(asked).toEqual([]);

    await regionOf(page).focus();
    await regionOf(page).selectOption({ label: 'Canada' });
    await expect(answerOf(page)).toContainText('Stream Lantern Play');
    await expect(answerOf(page)).toContainText('Rent Orchard Rentals, Paper Reel');
    await expect(answerOf(page)).toContainText(/Checked on \d+ [A-Z][a-z]+\./);
    await expect(regionOf(page)).toHaveAccessibleName(t.watch.changeRegion);
    await expect(regionOf(page)).toBeFocused();
    const credit = answerOf(page).getByRole('link', { name: t.watch.credit });
    await expect(credit).toHaveText(t.watch.credit);
    // The page of the film: a link that names the region would tell it to TMDB.
    await expect(credit).toHaveAttribute('href', /^https:\/\/www\.themoviedb\.org\/movie\/\d+$/);

    await openPick(page, picks, 1);
    await expect(answerOf(page)).toContainText('Lantern Play');
    await regionOf(page).selectOption('US');
    await expect(answerOf(page)).toContainText('Invented Channel 1');
    await openPick(page, picks);
    await expect(regionOf(page)).toHaveValue('US');
    await expect(answerOf(page)).toContainText('Invented Channel 1');
    await expect(answerOf(page)).not.toContainText('Lantern Play');

    await page.reload();
    await openPick(page, await askPicks(page));
    await expect(regionOf(page)).toHaveValue('US');
    // The region goes to this server only, and only for a film that is open.
    expect(new Set(asked.map((url) => new URL(url).host))).toEqual(new Set([new URL(page.url()).host]));
  });
});

test('a region without a service says what is known and when, never that the film is not available', async ({ page }) => {
  await keep(page, 'FR');
  const picks = await askPicks(page);
  await openPick(page, picks);
  await expect(answerOf(page)).toContainText(/No service known in France\. Checked on \d+ [A-Z][a-z]+\./);
  await expect(answerOf(page).getByTestId('watch-credit')).toHaveText(t.watch.credit);
  expect(await watchOf(page).innerText()).not.toMatch(/not available|unavailable|nowhere/i);
  await regionOf(page).selectOption('GB');
  await expect(answerOf(page)).toContainText('No service known in the United Kingdom.');
});

test('a film without services data has no such section', async ({ page }) => {
  await keep(page, 'CA');
  let picks: boolean[] = [];
  for (const mood of ['Cozy', 'Funny', 'Scary', 'Tense']) {
    picks = await askPicks(page, mood);
    if (picks.includes(false)) break;
  }
  expect(picks).toContain(false);
  const card = await showPick(page, picks.indexOf(false));
  await openDetail(card);
  await expect(card.getByTestId('films-like-this')).toBeVisible();
  await expect(watchOf(page)).toHaveCount(0);
});

test('with a blocked storage the choice holds for the page', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['getItem', 'setItem'] as const) {
      Storage.prototype[name] = () => {
        throw new DOMException('blocked', 'SecurityError');
      };
    }
  });
  const picks = await askPicks(page);
  await openPick(page, picks);
  await regionOf(page).selectOption('CA');
  await expect(answerOf(page)).toContainText('Lantern Play');
  await openPick(page, picks, 1);
  await expect(regionOf(page)).toHaveValue('CA');
  await expect(answerOf(page)).toContainText('Lantern Play');
});

test.describe('a late answer', () => {
  for (const [width, region] of [[320, 'US'], [390, 'CA'], [390, 'FR'], [1440, 'US'], [390, null], [1440, null]] as const) {
    test(`moves nothing at ${width} px (${region ?? 'the region of the browser'})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      if (region) await keep(page, region);
      let answer = () => {};
      const held = new Promise<void>((resolve) => (answer = resolve));
      await page.route(/\/watch\?/, async (route) => (await held, await route.continue()));
      const picks = await askPicks(page);
      const card = await openPick(page, picks);
      await expect(answerOf(page)).toHaveText(t.watch.loading);
      await settled(page);
      // A shift within half a second of a tap does not count, so the answer waits longer than that.
      await page.waitForTimeout(600);
      const link = card.getByTestId('films-like-this');
      const [before, shifts] = [await link.boundingBox(), await shiftInside(page, 'main')];
      answer();
      await expect(answerOf(page)).toContainText(t.watch.credit);
      await settled(page);
      expect(await link.boundingBox()).toEqual(before);
      expect((await shiftInside(page, 'main')) - shifts).toBe(0);
    });
  }
});

for (const width of [320, 390, 1440]) {
  test(`the preview ends at a whole name and counts the rest at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await keep(page, 'US');
    await openPick(page, await askPicks(page));
    const more = answerOf(page).getByRole('button', { name: /^Show \d+ more$/ });
    await expect(more).toBeVisible();
    await settled(page);
    const names = await answerOf(page).locator('.watch-services').evaluate((list) => {
      const { bottom } = list.getBoundingClientRect();
      // 24 services to stream and one to buy: each is read with its words, and seen when it ends over the cut.
      const text = [...list.querySelectorAll('p')].flatMap((p) => p.innerText.replace(/^(Stream|Rent|Buy) /, '').split(', ')).filter(Boolean);
      const seen = [...list.querySelectorAll<HTMLElement>('[data-service]')].filter((el) => getComputedStyle(el).visibility === 'visible');
      return { text, inside: seen.every((el) => [...el.getClientRects()].every((r) => r.bottom <= bottom + 1)) };
    });
    expect(names.inside).toBe(true);
    expect(names.text.length).toBeGreaterThan(1);
    expect(names.text).toEqual(Array.from({ length: names.text.length }, (_, i) => `Invented Channel ${i + 1}`));
    await expect(more).toHaveText(t.watch.more(25 - names.text.length));
    expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}

test('a first name longer than the preview is whole, and the rest is counted', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await keep(page, 'US');
  const long = 'International Documentary and Independent Cinema Collection of the Invented Channel for Small Screens and Large Rooms, Extended Evening Edition';
  await page.route(/\/watch\?/, async (route) => {
    const response = await route.fetch();
    const { watch } = (await response.json()) as { watch: { stream: string[] } };
    await route.fulfill({ response, json: { watch: { ...watch, stream: [long, ...watch.stream.slice(0, 2)], rent: [], buy: [] } } });
  });
  await openPick(page, await askPicks(page));
  const more = answerOf(page).getByRole('button', { name: /^Show \d more$/ });
  await expect(more).toBeVisible();
  const whole = () =>
    answerOf(page)
      .locator('.watch-services')
      .evaluate((list) => {
        const ends = [...list.querySelector('[data-service]')!.getClientRects()].map((r) => r.bottom);
        return { over: new Set(ends.map(Math.round)).size > 3, inside: Math.max(...ends) <= list.getBoundingClientRect().bottom + 1 };
      });
  expect(await whole()).toEqual({ over: true, inside: true });
  await more.click();
  await answerOf(page).getByRole('button', { name: t.watch.fewer }).click();
  await expect(more).toBeVisible();
  expect(await whole()).toEqual({ over: true, inside: true });
});

test('the credit keeps its last words and the arrow on one line at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await keep(page, 'CA');
  await openPick(page, await askPicks(page));
  const link = answerOf(page).getByTestId('watch-credit').getByRole('link');
  await settled(page);
  const { words, arrow } = await link.evaluate((el) => {
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let last: Node = el;
    while (texts.nextNode()) last = texts.currentNode;
    const at = last.textContent!.indexOf('through');
    range.setStart(last, at);
    range.setEnd(last, last.textContent!.length);
    const line = [...range.getClientRects()].map((r) => ({ top: r.top, bottom: r.bottom, right: r.right }));
    const { top, bottom, left } = el.querySelector('svg')!.getBoundingClientRect();
    return { words: line, arrow: { middle: (top + bottom) / 2, left } };
  });
  expect(words).toHaveLength(1);
  expect(arrow.middle).toBeGreaterThan(words[0]!.top);
  expect(arrow.middle).toBeLessThan(words[0]!.bottom);
  expect(arrow.left - words[0]!.right).toBeLessThan(10);
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('a long list is cut, and the keyboard opens it', async ({ page }) => {
  await keep(page, 'US');
  const picks = await askPicks(page);
  await openPick(page, picks);
  await watchOf(page).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const more = answerOf(page).getByRole('button', { name: /^Show \d+ more$/ });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  const last = answerOf(page).getByText('Paper Reel');
  await expect(last).not.toBeInViewport();
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(last).toBeInViewport();
  await expect(answerOf(page).getByRole('button', { name: t.watch.fewer })).toBeFocused();
});

test('a failure says so and can be tried again; a refused film loses the section', async ({ page }) => {
  await keep(page, 'CA');
  let status = 500;
  await page.route(/\/watch\?/, (route) => (status ? route.fulfill({ status, json: { error: { code: status === 404 ? 'unknown_film' : 'server_error', message: 'x' } } }) : route.continue()));
  const picks = await askPicks(page);
  await openPick(page, picks);
  await expect(answerOf(page)).toContainText(t.watch.failed);
  status = 0;
  await answerOf(page).getByRole('button', { name: t.tonight.retry }).click();
  await expect(answerOf(page)).toContainText('Lantern Play');
  // The section goes as soon as it comes near the screen, so there is nothing to scroll to.
  status = 404;
  const refused = page.waitForResponse(/\/watch\?/);
  await openDetail(await showPick(page, picks.indexOf(true, picks.indexOf(true) + 1)));
  await page.mouse.wheel(0, 400);
  expect((await refused).status()).toBe(404);
  await expect(watchOf(page)).toHaveCount(0);
});

test('details opened again ask again: an answer past its last day goes', async ({ page }) => {
  await keep(page, 'CA');
  const picks = await askPicks(page);
  const card = await openPick(page, picks);
  await expect(answerOf(page)).toContainText('Lantern Play');
  await page.route(/\/watch\?/, (route) => route.fulfill({ json: { watch: null } }));
  const details = card.getByTestId('card-more');
  await details.click();
  await expect(watchOf(page)).toHaveCount(0);
  const again = page.waitForResponse(/\/watch\?/);
  await details.click();
  await again;
  await expect(card.getByTestId('films-like-this')).toBeVisible();
  await expect(watchOf(page)).toHaveCount(0);
});

test('a typed service sets no limit, and the line says where the services are', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel(t.tonight.textLabel).fill('something cozy on Netflix');
  await page.keyboard.press('Enter');
  await expect(pickCards(page)).toHaveCount(5);
  await expect(page.getByTestId('understood-service')).toHaveText(t.understood.service(['on Netflix']));
  await expect(page.getByTestId('understood-unknown')).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as Theme[]) {
  test(`the section can be read and tapped in the ${theme} theme`, async ({ page }) => {
    await openIn(page, theme);
    await keep(page, 'US');
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const picks = await askPicks(page);
      await openPick(page, picks);
      await expect(answerOf(page)).toContainText(t.watch.credit);
      await watchOf(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      for (const control of await watchOf(page).locator('select, button, a').all()) {
        const box = (await control.boundingBox())!;
        expect(box.height, `${width} px: ${await control.innerText()}`).toBeGreaterThanOrEqual(44);
      }
      expect(await faint(page, '[data-testid="where-to-watch"]'), `${width} px`).toEqual([]);
      if (process.env.WATCH_SHOTS) await page.screenshot({ path: `${process.env.WATCH_SHOTS}/${theme}-${width}.png` });
    }
  });
}

test('Escape in the open list of regions leaves the film open, and the next one closes it', async ({ page }) => {
  await page.goto('/search?q=memento');
  const memento = searchRow(page, 'Memento');
  await openRow(memento);
  const region = memento.getByRole('combobox');
  const listOpen = () => region.evaluate((el) => el.matches(':open'));
  await region.focus();
  await page.keyboard.press('Space');
  await expect.poll(listOpen).toBe(true);
  await page.keyboard.press('Escape');
  await expect(region).toBeFocused();
  // The keys of a test go to the page and not to the open list, so the test itself closes the list.
  await region.blur();
  await expect.poll(listOpen).toBe(false);
  await region.focus();
  await page.keyboard.press('Escape');
  await expect(region).toHaveCount(0);
  await expect(memento.locator('.film-row-open')).toBeFocused();
});
