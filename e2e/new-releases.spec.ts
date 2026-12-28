import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { EMPTY_ABOUT } from '../src/server/about-answers.ts';
import { t } from '../src/i18n/index.ts';
import type { ProfileReleaseList } from '../src/server/releases.ts';
import { faint } from './contrast.ts';
import { listRow, openRow } from './lists.ts';
import { settled, shiftInside } from './paint.ts';
import { askMood, pickCards } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { inTheme, openIn, type Theme } from './theme.ts';

const PERSONAL = '**/api/v1/profile/fresh?**';
const DAY = 86_400_000;
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1440, height: 900 };

/** The first screens on which the way to the new releases must stand. At 1000 px the line lies on the foot of the picture. */
const SCREENS = [{ width: 320, height: 568 }, PHONE, { width: 768, height: 1024 }, { width: 1000, height: 700 }, LAPTOP, { width: 1680, height: 1050 }];

const shelf = (page: Page) => page.getByTestId('release-shelf');
const rows = (page: Page) => shelf(page).getByTestId('release-row');
const row = (page: Page, title: string) => rows(page).filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) });
const strip = (page: Page) => page.getByTestId('release-strip');
/** The ways to the shelf: one line over the moods, and at the open pick the pill on its picture or the button under the row of films. */
const line = (page: Page) => page.getByTestId('release-line');
const entry = (page: Page) => page.getByTestId(/^release-(pill|entry)$/).filter({ visible: true });
/** Every way to the shelf that a keyboard and a screen reader meet. */
const ways = (page: Page) => page.getByRole('button', { name: `${t.releases.title} ${t.releases.entry}`, exact: true });
const titles = (page: Page) => rows(page).locator('h3').allTextContents();

/** Opens Tonight and waits for the rows. */
async function openTonight(page: Page) {
  await page.goto('/');
  await expect(rows(page).first()).toBeVisible();
}

/** Answers for the profile of this browser, before a page of it opens. */
async function answerProfile(page: Page, data: object) {
  await startProfile(page);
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

/** The whole box of `part` stands on the screen, above the dock below 1000 px, and nothing lies over it. */
async function expectWhollyOnScreen(page: Page, part: Locator, at: string) {
  await settled(page);
  const seen = await part.evaluate((el) => {
    const { top, right, bottom, left, height } = el.getBoundingClientRect();
    const dock = innerWidth < 1000 ? document.querySelector('.site-nav')!.getBoundingClientRect().top : innerHeight;
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    // The middle of each side and the centre: a round end leaves its corners free.
    const points = [[x, top + 1], [right - 1, y], [x, y], [x, bottom - 1], [left + 1, y]] as const;
    const covered = points.filter(([x, y]) => !el.contains(document.elementFromPoint(x, y))).map((p) => p.map(Math.round).join());
    return { top, right, bottom, left, height, floor: Math.min(dock, innerHeight), width: innerWidth, covered };
  });
  const box = `${at}: y ${seen.top.toFixed(1)} to ${seen.bottom.toFixed(1)}, free down to ${seen.floor}`;
  test.info().annotations.push({ type: 'box', description: box });
  expect.soft(seen.top, box).toBeGreaterThanOrEqual(0);
  expect.soft(seen.bottom, box).toBeLessThanOrEqual(seen.floor);
  expect.soft(seen.left, box).toBeGreaterThanOrEqual(0);
  expect.soft(seen.right, box).toBeLessThanOrEqual(seen.width);
  expect.soft(seen.covered, `${box}: points under something else`).toEqual([]);
  return seen;
}

/** The way to the shelf is wholly on the first screen, with no scroll, and takes a thumb. */
async function expectEntry(page: Page, part: Locator, at: string) {
  await expect(part).toBeVisible({ timeout: 5_000 });
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect.soft((await expectWhollyOnScreen(page, part, at)).height, at).toBeGreaterThanOrEqual(44);
}

/** Tab meets the controls of the open pick from the top of the screen down, and the way to the shelf once, at its place. */
async function expectTabOrder(page: Page, at: string) {
  await page.getByTestId('request-change').focus();
  const met: Array<{ name: string; y: number }> = [];
  do {
    await page.keyboard.press('Tab');
    met.push(await page.evaluate(() => {
      const el = document.activeElement!;
      const part = ['.release-pill, .release-entry', '.card-row', '.pick-thumbs'].find((s) => el.closest(s));
      return { name: part ?? el.className, y: el.getBoundingClientRect().top + scrollY };
    }));
  } while (met.length < 20 && !met.at(-1)!.name.includes('card-more'));
  const text = `${at}: ${JSON.stringify(met)}`;
  expect.soft(met.filter((m) => m.name.includes('release')).length, text).toBe(1);
  expect.soft(met.some((m) => m.name === '.card-row') && met.some((m) => m.name === '.pick-thumbs'), text).toBe(true);
  const known = met.filter((m) => m.name.startsWith('.')).map((m) => m.y);
  expect.soft(known, text).toEqual([...known].sort((a, b) => a - b));
  await page.evaluate(() => scrollTo(0, 0));
}

/** The words of the way to the shelf that read badly on what is behind them. */
const faintWay = async (page: Page, scene?: string) => (await faint(page, scene)).filter((word) => [t.releases.title, t.releases.entry].some((own) => word.includes(`"${own}"`)));

test('the shelf shows three films, opens each in place and claims no channel without evidence', async ({ page }) => {
  await openTonight(page);
  await expect(shelf(page).getByRole('heading', { level: 2, name: t.releases.title })).toBeVisible();
  await expect(shelf(page)).toContainText(t.releases.lead);
  await expect(page.getByTestId('releases-as-of')).toContainText(t.releases.asOf(today()));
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

test('the day of a release has a line of its own, and the next one starts with the channel', async ({ page }) => {
  for (const viewport of [PHONE, { width: 320, height: 700 }, LAPTOP]) {
    await page.setViewportSize(viewport);
    await page.goto('/new-releases');
    const facts = factsOf(page);
    await expect(facts).toHaveCount(9);
    for (const [day, second = '', ...more] of await facts.evaluateAll((all) => all.map((el) => (el as HTMLElement).innerText.replaceAll('\u00a0', ' ').split('\n')))) {
      expect(day).toMatch(/^Released \d+ \w+ \d{4}$/);
      expect(second).not.toMatch(/^ ?·|·$/);
      expect(more).toEqual([]);
    }
    await expect(factsOf(page, 'Arrival').locator('span').last()).toHaveText(/^Cinema.release.· Sci-fi/);
    // A line that is too long breaks after a dot, so no line starts with one.
    expect(await facts.evaluateAll((all) => all.flatMap((el) => {
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const alone: string[] = [];
      while (text.nextNode()) {
        const [node, range] = [text.currentNode, document.createRange()];
        const top = (at: number) => (range.setStart(node, at), range.setEnd(node, at + 1), range.getBoundingClientRect().top);
        for (const dot of node.textContent!.matchAll(/·/g)) if (dot.index < 2 || top(dot.index) > top(dot.index - 2) + 2) alone.push(node.textContent!);
      }
      return alone;
    })), `${viewport.width} px`).toEqual([]);
  }
  await expect(factsOf(page, 'Arrival')).toHaveCSS('font-size', '15px');
  await expect(whole(page).locator('.film-row-title').first()).toHaveCSS('font-size', '22px');
});

test('on a laptop the title of the open release stands low on its picture', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await page.goto('/new-releases');
  const [scene, title] = [pane(page).locator('.release-scene'), pane(page).getByRole('heading', { level: 3 })];
  await expect(title).toBeVisible();
  await settled(page);
  expect((await scene.boundingBox())!.height).toBe(468);
  const { y } = (await title.boundingBox())!;
  expect(y).toBeGreaterThanOrEqual(388);
  expect(y).toBeLessThanOrEqual(392);
});

test('on a phone the name of the site has a ground of its own over the skyline', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/new-releases');
  const name = page.locator('.wordmark');
  const night = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--night-shade)';
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  await expect(name).toHaveCSS('background-color', night);
  await expect(name).toHaveCSS('padding', '0px 12px 0px 8px');
  expect((await name.boundingBox())!.height).toBe(44);
  await page.setViewportSize(LAPTOP);
  await expect(name).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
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
  await startProfile(page);
  await openTonight(page);
  await openRow(row(page, 'Arrival'));
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST');
  await row(page, 'Arrival').getByRole('button', { name: t.actions.watchlist }).click();
  expect((await saved).ok()).toBe(true);
  await expect(row(page, 'Arrival').getByRole('button', { name: t.actions.onList })).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/list');
  await expect(listRow(page, 'watchlist', 'Arrival')).toBeVisible();
});

test('a film on Tonight is on the list in the picks and on the shelf at once, whichever button was used', async ({ page }) => {
  await startProfile(page);
  // One of the picks stands in the place of a catalogue film on the shelf.
  await page.route('**/api/v1/recommend', async (route) => {
    const response = await route.fetch();
    const answer = await response.json();
    const { film } = answer.items[0];
    await editList(page, (list) => {
      list.items = [{ ...list.items.find((f) => f.film)!, id: film.id, title: film.title, film }];
    });
    await route.fulfill({ response, json: answer });
  });
  await page.route(PERSONAL, (route) => route.abort());
  await askMood(page);
  const title = (await pickCards(page).first().locator('h3').textContent())!;
  await shelf(page).getByRole('button', { name: t.tonight.retry }).click();
  await openRow(row(page, title));
  const shelfButton = row(page, title).locator('[data-action="watchlist"]');
  const pickButton = pickCards(page).first().locator('[data-action="watchlist"]');
  await expect(shelfButton).toHaveAttribute('aria-pressed', 'false');
  await pickButton.click();
  await expect(shelfButton).toHaveAttribute('aria-pressed', 'true');
  await shelfButton.click();
  await expect(pickButton).toHaveAttribute('aria-pressed', 'false');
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
  await expectWhollyOnScreen(page, shelf(page).getByRole('heading', { level: 2 }), 'the heading after "Show them"');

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
  // The page has loaded in full since: at most a first visit has begun.
  expect(await page.evaluate(() => [JSON.parse(localStorage.getItem('cinematch.visits') ?? 'null')?.before ?? null, localStorage.getItem('cinematch.releases-closed')])).toEqual([null, null]);
});

test('a strip closed under "With kids" stays closed after a reload, which shows the films of everybody again', async ({ page }) => {
  await visitedBefore(page);
  // The kids' film joined first, so the others are later than all that the closed strip counted.
  await editList(page, (list) => {
    for (const film of list.items) film.listedAt = new Date(Math.floor(Date.now() / DAY) * DAY - (film.title === 'Paddington 2' ? 3 : 2) * DAY).toISOString();
  });
  await openTonight(page);
  await expect(strip(page)).toBeVisible();
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: t.company.kids, exact: true }).check();
  await expect.poll(() => titles(page)).toEqual(['Paddington 2']);
  await strip(page).getByRole('button', { name: t.releases.close, exact: true }).click();
  await expect(strip(page)).toHaveCount(0);
  await page.reload();
  await expect(rows(page)).toHaveCount(3);
  await expect(strip(page)).toHaveCount(0);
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
  let answered = false;
  const early: string[] = [];
  page.on('request', (r) => !answered && r.url().includes('/profile/fresh') && early.push(r.url()));
  await page.route('**/api/v1/profile', async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    answered = true;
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
  expect(early).toEqual([]);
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

test('the answer "Kids" given after a mood request holds for the shelf without a reload', async ({ page }) => {
  await askMood(page);
  await expect(page.getByTestId('releases-soon')).toBeVisible();
  const go = (name: string) => page.getByRole('navigation').last().getByRole('link', { name, exact: true }).click();
  await go(t.nav.you);
  await expect(page).toHaveURL(/\/you/);
  await answerProfile(page, { about: { ...EMPTY_ABOUT, watchWith: ['kids'] } });
  await go(t.nav.tonight);
  await expect.poll(() => titles(page)).toEqual(['Paddington 2']);
  await expect(page.getByTestId('releases-soon')).toHaveCount(0);
});

test('a request typed for the kids holds for the shelf until the next request', async ({ page }) => {
  await openTonight(page);
  const field = page.getByLabel(t.tonight.textLabel);
  await field.fill('a cozy film with the kids');
  await field.press('Enter');
  await expect(pickCards(page).first()).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(['Paddington 2']);
  await expect(page.getByTestId('releases-soon')).toHaveCount(0);
  await page.getByTestId('request-change').click();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect.poll(() => titles(page)).toHaveLength(3);
});

test('a request typed for the kids has the films of the kids on the shelf before its first picks', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/recommend', async (route) => {
    await held;
    await route.continue().catch(() => {});
  });
  await openTonight(page);
  const field = page.getByLabel(t.tonight.textLabel);
  await field.fill('a cozy film with the kids');
  await field.press('Enter');
  await expect.poll(() => titles(page)).toEqual(['Paddington 2']);
  await expect(page.getByTestId('releases-soon')).toHaveCount(0);
  release();
  await expect(pickCards(page).first()).toBeVisible();
  expect(await titles(page)).toEqual(['Paddington 2']);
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
  // The focus scrolls the page, so only the place across counts.
  const wordsAt = async () => (await entry(page).locator('.link-row-name').boundingBox())!.x;
  const failedAt = await wordsAt();
  await page.getByTestId('releases-error').getByRole('button', { name: t.tonight.retry }).click();
  await expect(page.getByRole('heading', { level: 2, name: t.releases.title })).toBeFocused();
  await expect(rows(page)).toHaveCount(3);
  expect(await wordsAt()).toBe(failedAt);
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
      await expect(rows(page)).toHaveCount(3);
      await settled(page);
      await expectEntry(page, entry(page), 'picks');
      // The words name the list, and say nothing of the mood.
      await expect(entry(page)).toHaveText(`${t.releases.title}${t.releases.entry}`);
      // One line of text and the arrow, with nothing drawn beside it.
      const [name, value] = await Promise.all(['.link-row-name', '.link-row-value'].map(async (part) => (await entry(page).locator(part).boundingBox())!));
      expect(value!.x).toBeGreaterThan(name!.x + name!.width);
      await expect(entry(page).locator(':scope > :not(.link-row-name, .link-row-value, .icon)')).toHaveCount(0);
      const bounds = async () => {
        const card = pickCards(page).first();
        return Promise.all([card.locator('h3'), card.locator('[data-action="watchlist"]'), page.getByTestId('pick-thumbs').first()].map((part) => part.boundingBox()));
      };
      const withEntry = await bounds();
      const [title, add] = withEntry;
      expect(title!.y).toBeLessThanOrEqual(260);
      expect(add!.y + add!.height).toBeLessThanOrEqual(480);
      await page.getByTestId('release-entry').evaluate((el) => (el.style.display = 'none'));
      expect(await bounds()).toEqual(withEntry);
      await page.getByTestId('release-entry').evaluate((el) => (el.style.display = ''));
      await entry(page).click();
      await expect(shelf(page).getByRole('heading', { level: 2 })).toBeFocused();
      await expectWhollyOnScreen(page, shelf(page).getByRole('heading', { level: 2 }), 'the heading after the entry');
    });

    for (const viewport of SCREENS) {
      test(`the way to the shelf is wholly on the first screen at ${viewport.width}x${viewport.height}, before a request and after`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await openTonight(page);
        await expect(page.getByTestId('first-run')).toBeVisible();
        await expectEntry(page, line(page), 'first visit');
        await expect(ways(page)).toHaveCount(1);
        await expect(line(page)).toHaveText(`${t.releases.title}${t.releases.entry}`);
        expect(await faintWay(page, '.ask')).toEqual([]);
        await line(page).click();
        await expect(shelf(page).getByRole('heading', { level: 2 })).toBeFocused();

        await page.evaluate(() => scrollTo(0, 0));
        await page.getByTestId('first-run').getByRole('button', { name: t.tonight.firstRunLater }).click();
        await openTonight(page);
        await expect(page.getByTestId('first-run')).toBeHidden();
        await expectEntry(page, line(page), 'returning');
        expect(await faintWay(page, '.ask')).toEqual([]);

        await page.getByRole('button', { name: /^Cozy/ }).click();
        await expect(pickCards(page)).toHaveCount(5);
        await expect(line(page)).toBeHidden();
        await expectEntry(page, entry(page), 'picks');
        await expect(ways(page)).toHaveCount(1);
        expect(await faintWay(page)).toEqual([]);
        // From 1000 px the films stand in a column of their own, beside the pick.
        if (viewport.width < 1000) await expectTabOrder(page, 'picks');

        // A typed request puts its chips under the row of films.
        await page.getByTestId('request-change').click();
        await expectEntry(page, line(page), 'chooser open again');
        await expect(ways(page)).toHaveCount(1);
        await page.getByLabel(t.tonight.textLabel).fill('like Arrival, but newer, under 2 hours');
        await page.getByRole('button', { name: t.tonight.textSubmit, exact: true }).click();
        await expect(page.locator('.results-notes')).toBeVisible();
        await expectEntry(page, entry(page), 'picks of a typed request');
        await expect(ways(page)).toHaveCount(1);
        expect(await faintWay(page)).toEqual([]);
        if (viewport.width < 1000) await expectTabOrder(page, 'picks of a typed request');
      });
    }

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
      ...[...document.querySelectorAll<HTMLElement>('.release-shelf :is(button, a), .release-strip button, .release-line, .release-pill, .release-entry')].filter((el) => el.checkVisibility() && Math.min(el.offsetWidth, el.offsetHeight) < 44).map((el) => `${el.className} ${el.offsetWidth}x${el.offsetHeight}`),
    ]);
  await openTonight(page);
  await expect(strip(page)).toBeVisible();
  for (const title of ['Arrival', 'The Lantern Ferry']) await openRow(row(page, title));
  expect(await faults()).toEqual([]);
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(entry(page)).toBeVisible();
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

for (const viewport of [{ width: 320, height: 568 }, PHONE, LAPTOP]) {
  test(`the line over the moods keeps its place at ${viewport.width} px when the list is late, fails or is empty`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const day = new Date(Date.now() - 9 * DAY).toISOString().slice(0, 10);
    const answers: Array<[words: string, change: object | null]> = [
      [`${t.releases.title}${t.releases.entry}`, {}],
      [t.releases.failed, null],
      [t.releases.noMatch, { items: [], empty: 'no-match' }],
      [t.releases.stale(day), { asOf: day, stale: true, items: [], empty: 'stale' }],
      ['', { asOf: null, items: [], empty: 'never-filled' }],
    ];
    const places = () => page.evaluate(() => ['.release-line', '.moods'].map((s) => { const { y, height } = document.querySelector(s)!.getBoundingClientRect(); return [y, height]; }));
    for (const [words, change] of answers) {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.unroute(PERSONAL);
      await page.route(PERSONAL, async (route) => {
        await held;
        if (!change) return route.fulfill({ status: 500, json: { error: { code: 'internal', message: 'x' } } });
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), ...change } });
      });
      const asked = page.waitForRequest(PERSONAL);
      await page.goto('/');
      await asked;
      await settled(page);
      const before = await places();
      release();
      await expect(shelf(page).and(page.locator('[aria-busy="true"]'))).toHaveCount(0);
      await expect(line(page)).toHaveText(words);
      // Only a list with films has a way to them.
      await expect(line(page).and(page.locator('button'))).toHaveCount(change && !('items' in change) ? 1 : 0);
      await settled(page);
      expect(await places(), words).toEqual(before);
      expect(await shiftInside(page, '.hero, .ask-notes, .release-line, .moods'), words).toBe(0);
    }
  });
}

const whole = (page: Page) => page.getByTestId('release-list');
const listed = (page: Page) => whole(page).getByTestId('release-row');
const listedRow = (page: Page, title: string) => listed(page).filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) });
const listedTitles = (page: Page) => listed(page).locator('h3').allTextContents();
const pane = (page: Page) => page.getByTestId('release-pane');
const factsOf = (page: Page, title?: string) => (title ? listedRow(page, title) : listed(page)).locator('.film-row-meta');
const today = () => new Date().toISOString().slice(0, 10);
/** Gives the profile a taste, with a loved film that is on no release list. */
const loveFilm = async (page: Page) => {
  await startProfile(page);
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: 'Q108006', kind: 'seen', rating: 9 } })).ok()).toBe(true);
};

test.describe('the whole lists', () => {
  test.use({ viewport: PHONE });

  test('the recent films have the order of the list and its full day; Tonight is their tab', async ({ page }) => {
    await page.goto('/new-releases');
    await expect(listed(page)).toHaveCount(9);
    const list = (await (await page.request.get('/api/v1/profile/fresh?window=now&order=views')).json()) as ProfileReleaseList;
    expect(await listedTitles(page)).toEqual(list.items.map((i) => i.title));
    await expect(page.getByTestId('releases-as-of')).toHaveText(`${t.releases.count(9)} · ${t.releases.asOf(today())}`);
    await expect(page).toHaveTitle(t.meta.releasesTitle);
    await expect(whole(page)).toContainText(t.releases.nowLead);
    await expect(page.getByTestId('releases-sources')).toContainText(t.releases.sourcesLine);
    await expect(page.getByRole('navigation').getByRole('link', { name: t.nav.tonight })).toHaveAttribute('aria-current', 'page');
    // No taste yet: the order is a line of text, not a choice.
    await expect(whole(page).getByRole('combobox')).toHaveCount(0);
    await openRow(listedRow(page, 'The Lantern Ferry'));
    await expect(listedRow(page, 'The Lantern Ferry')).toContainText('Norway · Streaming · Wikidata');
    // Apart from the lead, which says what "Cinema release" is not, no word claims a cinema shows a film now.
    const words = (await page.locator('main').innerText()).replace(t.releases.nowLead, '');
    expect(words).not.toMatch(/in cinemas|showing|playing|on today/i);
  });

  test('"Cinema releases" leaves only films with evidence, and a reload keeps it', async ({ page }) => {
    await page.goto('/new-releases');
    await expect(listed(page)).toHaveCount(9);
    const filter = page.getByRole('checkbox', { name: t.releases.cinemaOnly });
    await filter.check();
    await expect(page).toHaveURL(/channel=cinema/);
    // Perfect Days came to cinemas and to streaming, so it stays; a film with no stated channel goes.
    expect((await listedTitles(page)).sort()).toEqual(['Arrival', 'Paddington 2', 'Perfect Days', 'The Orchard Below']);
    await page.reload();
    await expect(listed(page)).toHaveCount(4);
    await expect(filter).toBeChecked();
    await editList(page, (list) => (list.items = list.items.filter((i) => !i.cinemaRelease)));
    await page.reload();
    await expect(page.getByTestId('releases-no-cinema')).toContainText(t.releases.noCinema);
    await page.getByRole('button', { name: t.releases.clearFilter }).click();
    await expect(listed(page)).toHaveCount(5);
    await expect(filter).toBeFocused();
    await expect(page).not.toHaveURL(/channel/);
  });

  test('"At home" keeps the films with a stated release to watch at home, alone and beside "Cinema releases"', async ({ page }) => {
    await page.goto('/new-releases');
    await expect(listed(page)).toHaveCount(9);
    const all = ((await (await page.request.get('/api/v1/profile/fresh?window=now&order=views')).json()) as ProfileReleaseList).items;
    const home = page.getByRole('checkbox', { name: t.releases.homeOnly });
    const cinema = page.getByRole('checkbox', { name: t.releases.cinemaOnly });
    await expect(page.getByTestId('releases-unstated')).toHaveCount(0);
    await home.focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/channel=home/);
    // Streaming, TV, streaming beside the cinema, video.
    expect(await listedTitles(page)).toEqual(['The Lantern Ferry', 'Salt Road Sonata', 'Perfect Days', 'Nine Letters to Winter']);
    await expect(page.getByTestId('releases-unstated')).toHaveText(t.releases.unstated(all.filter((i) => i.channels.length === 0).length));
    // Both on: a film must have both.
    await cinema.check();
    expect(await listedTitles(page)).toEqual(['Perfect Days']);
    await page.reload();
    await expect(home).toBeChecked();
    await expect(cinema).toBeChecked();
    await expect(listed(page)).toHaveCount(1);

    await editList(page, (list) => (list.items = list.items.filter((i) => i.channels.length === 0 || i.channels.join() === 'cinema')));
    await page.reload();
    await expect(page.getByTestId('releases-no-both')).toContainText(t.releases.noBoth);
    await cinema.uncheck();
    await expect(page.getByTestId('releases-no-home')).toContainText(t.releases.noHomeText);
    await page.getByRole('button', { name: t.releases.clearFilter }).click();
    await expect(home).toBeFocused();
    await expect(home).not.toBeChecked();
    await expect(page).not.toHaveURL(/channel/);
    // No text of the filter says that a film is not there to watch.
    expect([t.releases.noHome, t.releases.noHomeText, t.releases.unstated(3)].join()).not.toMatch(/not available|unavailable/i);
  });

  test('the films to come stand by month, 20 first, with an expected day and nothing to rate or save', async ({ page }) => {
    await page.goto('/new-releases?view=soon');
    await expect(listed(page)).toHaveCount(20);
    await expect(page.getByTestId('releases-as-of')).toContainText(t.releases.count(25, 20));
    await expect(whole(page)).toContainText(t.releases.soonLead);
    const list = (await (await page.request.get('/api/v1/profile/fresh?window=soon&order=views')).json()) as ProfileReleaseList;
    const days = list.items.map((i) => i.releaseDate);
    expect(days).toEqual([...days].sort());
    const more = page.getByRole('button', { name: t.releases.more });
    await more.click();
    await expect(more).toHaveCount(0);
    expect(await listedTitles(page)).toEqual(list.items.map((i) => i.title));
    await expect(listed(page).nth(20).locator('.film-row-open')).toBeFocused();
    expect(await whole(page).locator('.release-group').allTextContents()).toEqual([...new Set(days.map(t.releases.month))]);
    const film = listed(page).first();
    await openRow(film);
    await expect(film.locator('.film-row-meta')).toContainText(/^Expected/);
    await expect(film).toContainText(t.releases.expectedDays);
    await expect(film.getByRole('button')).toHaveCount(1);
    await expect(film.getByRole('radio')).toHaveCount(0);
    await expect(film.getByTestId('row-line')).toHaveCount(0);
    await film.getByRole('link').first().focus();
    await page.keyboard.press('Escape');
    await expect(film.locator('.film-row-open')).toBeFocused();
    await expect(film).not.toContainText(t.releases.expectedDays);
  });

  test('the order "For your taste" says how many films it compared, and why', async ({ page }) => {
    await loveFilm(page);
    await page.goto('/new-releases');
    await expect(listed(page)).toHaveCount(9);
    const order = page.getByRole('combobox', { name: t.releases.orderLabel });
    await order.focus();
    await order.selectOption('taste');
    await expect(page.getByTestId('releases-compared')).toHaveText(t.releases.compared(3, 9));
    await expect(page.getByRole('heading', { level: 2, name: t.releases.notCompared })).toBeVisible();
    expect((await listedTitles(page)).slice(0, 3).sort()).toEqual(['Arrival', 'Paddington 2', 'Perfect Days']);
    await expect(listed(page).getByTestId('row-line')).toHaveCount(3);
    await expect(order).toBeFocused();
  });

  test('a failed change of order keeps the order as a choice, with its focus', async ({ page }) => {
    await loveFilm(page);
    await page.goto('/new-releases');
    await expect(listed(page)).toHaveCount(9);
    await page.route(PERSONAL, (route) => (route.request().url().includes('order=taste') ? route.fulfill({ status: 500, json: { error: { code: 'internal', message: 'x' } } }) : route.continue()));
    const order = page.getByRole('combobox', { name: t.releases.orderLabel });
    await order.focus();
    await order.selectOption('taste');
    await expect(page.getByTestId('releases-error')).toBeVisible();
    await expect(order).toBeFocused();
    await order.selectOption('views');
    await expect(listed(page)).toHaveCount(9);
  });

  for (const [who, answers, films] of [
    ['a viewer under 18', { birthYear: new Date().getUTCFullYear() - 15 }, ['Arrival', 'Paddington 2', 'Perfect Days']],
    ['the answer "Kids"', { about: { ...EMPTY_ABOUT, watchWith: ['kids'] } }, ['Paddington 2']],
  ] as const) {
    test(`${who}: a short list with its reason, and no film to come, also after a reload`, async ({ page }) => {
      await answerProfile(page, answers);
      await page.goto('/new-releases');
      await expect(listed(page)).toHaveCount(films.length);
      expect(await listedTitles(page)).toEqual(films);
      await expect(page.getByTestId('releases-rated-only')).toHaveText(t.releases.ratedOnly);
      // The only film of a list is open.
      await expect(whole(page).locator('.film-row-open[aria-expanded="true"]')).toHaveCount(films.length === 1 ? 1 : 0);
      await page.getByRole('link', { name: t.releases.views.soon }).click();
      const closed = page.getByTestId('releases-soon-closed');
      for (let visit = 0; visit < 2; visit++) {
        await expect(closed).toContainText(t.releases.soonClosed);
        await expect(closed).toContainText(t.releases.soonClosedText);
        await expect(closed).not.toContainText(/\d/);
        await expect(listed(page)).toHaveCount(0);
        await page.reload();
      }
      await closed.getByRole('link', { name: t.releases.toRecent }).click();
      await expect(listed(page)).toHaveCount(films.length);
    });
  }

  test('a company chosen on Tonight stays through the list, a reload and Back', async ({ page }) => {
    await answerProfile(page, { about: { ...EMPTY_ABOUT, watchWith: ['kids'] } });
    await openTonight(page);
    expect(await titles(page)).toEqual(['Paddington 2']);
    await page.getByTestId('filters-toggle').click();
    await page.getByRole('radio', { name: t.company.solo, exact: true }).check();
    await expect(rows(page)).toHaveCount(3);
    await page.getByTestId('releases-all').click();
    await expect(page).toHaveURL(/company=solo/);
    await expect(listed(page)).toHaveCount(9);
    await page.reload();
    await expect(listed(page)).toHaveCount(9);
    await page.getByRole('link', { name: t.releases.views.soon }).click();
    await expect(listed(page)).toHaveCount(20);
    await page.goBack();
    await expect(listed(page)).toHaveCount(9);
    await page.goto('/new-releases?company=any');
    await expect(listed(page)).toHaveCount(9);
  });

  test('failed, never filled, too old and no match are four different texts', async ({ page }) => {
    const day = new Date(Date.now() - 9 * DAY).toISOString().slice(0, 10);
    await page.route(PERSONAL, (route) => route.fulfill({ status: 500, json: { error: { code: 'internal', message: 'x' } } }));
    await page.goto('/new-releases');
    await expect(page.getByTestId('releases-error')).toContainText(t.releases.failed);
    await page.unroute(PERSONAL);
    await page.getByRole('button', { name: t.tonight.retry }).click();
    await expect(listed(page)).toHaveCount(9);
    for (const [id, words, change] of [
      ['never-filled', t.releases.neverFilled, { asOf: null, items: [], empty: 'never-filled' }],
      ['stale', t.releases.stale(day), { asOf: day, stale: true, items: [], empty: 'stale' }],
      ['no-match', t.releases.noMatch, { items: [], empty: 'no-match' }],
    ] as const) {
      await editList(page, (list) => Object.assign(list, change));
      await page.reload();
      await expect(page.getByTestId(`releases-${id}`)).toHaveText(words);
    }
    // Old lists that still have films show both.
    await editList(page, (list) => Object.assign(list, { asOf: day, stale: true }));
    await page.reload();
    await expect(page.getByTestId('releases-stale')).toHaveText(t.releases.stale(day));
    await expect(listed(page)).toHaveCount(9);
  });

  test('at most six pictures come with the first screen of a phone', async ({ page }) => {
    await page.goto('/new-releases');
    await expect(listed(page)).toHaveCount(9);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => [...document.images].filter((img) => img.complete && img.naturalWidth > 0).length)).toBeLessThanOrEqual(6);
  });
});

test('on a laptop a row shows its film in the pane, Escape goes back, and a saved film stays saved', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await page.goto('/new-releases');
  await expect(pane(page).getByRole('heading', { level: 3 })).toHaveText('Arrival');
  await pane(page).getByRole('button', { name: t.actions.watchlist }).click();
  await expect(pane(page).getByRole('button', { name: t.actions.onList })).toHaveAttribute('aria-pressed', 'true');
  const ferry = listedRow(page, 'The Lantern Ferry').locator('.film-row-open');
  await ferry.focus();
  await page.keyboard.press('Enter');
  await expect(pane(page).getByRole('heading', { level: 3 })).toHaveText('The Lantern Ferry');
  await expect(pane(page).getByRole('heading', { level: 3 })).toBeFocused();
  await expect(ferry).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Escape');
  await expect(ferry).toBeFocused();
  await listedRow(page, 'Arrival').locator('.film-row-open').click();
  await expect(pane(page).getByRole('button', { name: t.actions.onList })).toBeVisible();
  // The pane keeps its place while the list scrolls.
  await page.evaluate(() => scrollTo(0, 300));
  await expect.poll(async () => Math.round((await pane(page).boundingBox())!.y)).toBe(0);
});

for (const theme of ['light', 'dark'] as const) {
  test.describe(`the whole lists in the ${theme} theme`, () => {
    inTheme(theme);
    for (const viewport of [{ width: 320, height: 700 }, PHONE, { width: 768, height: 1024 }, { width: 1000, height: 700 }, LAPTOP, { width: 1680, height: 1000 }]) {
      test(`read well, fit and do not move at ${viewport.width} px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await visitedBefore(page);
        await joined(page, 3);
        for (const view of ['', '?view=soon']) {
          await page.goto(`/new-releases${view}`);
          await expect(listed(page).first()).toBeVisible();
          await settled(page);
          expect(await shiftInside(page, 'body'), `shift ${view}`).toBe(0);
          expect(await faint(page, 'main'), `contrast ${view}`).toEqual([]);
          await openRow(listed(page).nth(1));
          expect(await faint(page, viewport.width < 1000 ? '.release-side' : '.release-pane'), `contrast of the open film ${view}`).toEqual([]);
          const faults = await page.evaluate(() => [
            ...(document.documentElement.scrollWidth > document.documentElement.clientWidth ? ['sideways'] : []),
            ...[...document.querySelectorAll<HTMLElement>('main :is(button, a, select, label)')].filter((el) => Math.min(el.offsetWidth, el.offsetHeight) < 44).map((el) => `${el.className} ${el.offsetWidth}x${el.offsetHeight}`),
          ]);
          expect(faults, view).toEqual([]);
        }
      });
    }

    for (const viewport of [PHONE, LAPTOP]) {
      test(`the closed list of films to come reads well at ${viewport.width} px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto('/new-releases?view=soon&company=kids');
        await expect(page.getByTestId('releases-soon-closed')).toBeVisible();
        await settled(page);
        expect(await faint(page, 'main')).toEqual([]);
      });
    }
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

      test(`shots of the lists, ${theme}, ${viewport.width}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await openIn(page, theme);
        await visitedBefore(page);
        await joined(page, 3);
        await loveFilm(page);
        for (const [name, address] of [['now', ''], ['soon', '?view=soon'], ['short', '?company=kids'], ['closed', '?view=soon&company=kids']] as const) {
          await page.goto(`/new-releases${address}`);
          await expect(whole(page)).toHaveAttribute('aria-busy', 'false');
          await settled(page);
          await page.waitForLoadState('networkidle');
          await page.screenshot({ path: `${process.env.SHOTS}/${name}-${theme}-${viewport.width}.png`, scale: 'css' });
        }
      });
    }
  }
}
