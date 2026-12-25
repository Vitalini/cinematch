import { expect, request, test, type Browser, type Locator, type Page } from '@playwright/test';
import { fixtureImages } from '../src/db/fixture-images.ts';
import { t } from '../src/i18n/index.ts';
import { EMPTY_ABOUT } from '../src/server/about-answers.ts';
import { CONSUMER_ROUTES, fillProfile, openRoute } from './consumer-routes.ts';
import { faint } from './contrast.ts';
import { openRow, searchRow } from './lists.ts';
import { settled, shiftInside } from './paint.ts';
import { askMood, pickCards, showPick } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openTaste } from './taste.ts';
import { inTheme } from './theme.ts';

/** The server with film images on. Every image is drawn here: no test meets a real one. */
const IMAGES = '**/api/v1/film-images/**';
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1440, height: 900 };
const LONG_TITLE = 'The Lord of the Rings: The Fellowship of the Ring';

const svg = (inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">${inside}</svg>`;
const PICTURES = {
  white: svg('<rect width="1280" height="720" fill="#fff"/>'),
  black: svg('<rect width="1280" height="720"/>'),
  checker: svg('<pattern id="p" width="12" height="12" patternUnits="userSpaceOnUse"><path fill="#fff" d="M0 0h12v12H0z"/><path d="M0 0h6v6H0zM6 6h6v6H6z"/></pattern><rect width="1280" height="720" fill="url(#p)"/>'),
  face: svg('<rect width="1280" height="720" fill="#7d9bb0"/><path d="M0 560 420 380l420 160 440-190v370H0z" fill="#46604f"/><path d="M470 720q20-170 210-170t210 170z" fill="#8c3f35"/><ellipse cx="680" cy="330" rx="130" ry="170" fill="#d9a583"/><circle cx="635" cy="305" r="13"/><circle cx="725" cy="305" r="13"/><path d="M630 410q50 40 100 0" fill="none" stroke="#5b2a22" stroke-width="10"/>'),
};
type Picture = keyof typeof PICTURES;
/** The middle of a picture as a poster, two wide and three high. */
const poster = (picture: Picture) => PICTURES[picture].replace('width="1280"', 'width="480" viewBox="440 0 480 720"');
const TAG = '0123456789ab';

/** Answers every image request, and counts them. A broken file says it is a picture and is none. */
async function images(page: Page, { picture = 'face' as Picture, after = 0, status = 200, broken = false } = {}) {
  const now = { picture, asked: [] as string[] };
  await page.route(IMAGES, async (route) => {
    const address = route.request().url();
    now.asked.push(address);
    if (after) await new Promise((done) => setTimeout(done, after));
    if (broken) await route.fulfill({ contentType: 'image/jpeg', body: 'not a picture' });
    else await route.fulfill(status === 200 ? { contentType: 'image/svg+xml', headers: { 'cache-control': 'no-store' }, body: address.includes('/poster/') ? poster(now.picture) : PICTURES[now.picture] } : { status });
  });
  return now;
}

/** Gives every pick a backdrop, these ones a poster too, and the first one a title. */
async function pictured(page: Page, { posters = [] as number[], title = LONG_TITLE } = {}) {
  await page.route('**/api/v1/recommend', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const [i, { film }] of body.items.entries()) film.images = { backdrop: TAG, ...(posters.includes(i) && { poster: TAG }) };
    body.items[0].film.title = title;
    await route.fulfill({ response, json: body });
  });
}

const ALL = [0, 1, 2, 3, 4];

const photo = (place: Locator) => place.locator('.film-photo[data-shown]');
const scene = (place: Locator) => place.locator('.film-art > img:not(.film-photo)');
/** The first row with an image. */
const picturedRow = (page: Page) => page.locator('.scene-row:has(.film-photo)').first();

const save = async (page: Page, ids: string[]) => {
  await startProfile(page);
  for (const filmId of ids) expect((await page.request.post('/api/v1/reactions', { data: { filmId, kind: 'watchlist' } })).ok()).toBe(true);
};
/** Arrival and three others: each kind of film is there. */
const SAVED = ['Q20382729', 'Q190908', 'Q39571', 'Q196602'];

test('the open film shows its backdrop, and its scene when it has none', async ({ page }) => {
  await images(page);
  const answer = page.waitForResponse('**/api/v1/recommend');
  await askMood(page);
  const { items } = (await (await answer).json()) as { items: Array<{ film: { id: string } }> };
  const kinds = items.map(({ film }) => fixtureImages(film.id).backdrop);
  expect(new Set(kinds).size, 'both kinds of film are picked').toBe(2);
  for (const [i, backdrop] of kinds.entries()) {
    const place = (await showPick(page, i)).locator('.card-scene');
    await expect(backdrop ? photo(place) : scene(place)).toBeVisible();
    await expect(backdrop ? scene(place) : place.locator('.film-photo')).toHaveCount(0);
    if (backdrop) await expect(photo(place)).toHaveAttribute('alt', '');
  }
});

test('the credit stands once on each page with film pictures, right after the content, and on no other', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await images(page);
  // The content comes late, so a credit that waits in view would be pushed.
  await page.route(/\/api\/v1\/(profile|search|recommend|onboarding)/, async (route) => {
    await new Promise((done) => setTimeout(done, 700));
    await route.fallback();
  });
  const away = outside(page, baseURL!);
  await fillProfile(page);
  // The profile was filled past the screens, so one visit lets the browser remember its summary, as a returning one does.
  await openRoute(page, CONSUMER_ROUTES[0]!);
  const credit = page.getByTestId('film-credit');
  for (const route of CONSUMER_ROUTES) {
    await openRoute(page, route);
    const bare = ['/stats', '/you', '/you/data', '/about', '/no-such-page'].includes(route[0]);
    await expect(credit, route[0]).toHaveCount(bare ? 0 : 1);
    // A `preconnect` opens a connection with no request, so the addresses of the page are read too.
    expect(await page.evaluate(() => [...document.querySelectorAll('link[href], [src], [srcset]')].flatMap((el) => [el.getAttribute('href'), el.getAttribute('src'), ...(el.getAttribute('srcset') ?? '').split(',').map((part) => part.trim().split(' ')[0])]).filter((address) => address && !address.startsWith('data:') && new URL(address, location.href).origin !== location.origin)), route[0]).toEqual([]);
    if (bare) {
      await expect(page.locator('.film-photo'), route[0]).toHaveCount(0);
      continue;
    }
    await expect(credit).toContainText('This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.');
    await expect(credit, route[0]).toBeVisible();
    const [content, foot] = [(await page.locator('.credited-page').boundingBox())!, (await credit.boundingBox())!];
    expect.soft(foot.y - content.y - content.height, `${route[0]}: after the content`).toBeCloseTo(42, 0);
    expect.soft(await shiftInside(page, 'body'), `${route[0]}: nothing moves`).toBe(0);
  }
  expect(away).toEqual([]);
  await page.goto('/list');
  await expect(credit.getByRole('img', { name: 'TMDB' })).not.toHaveJSProperty('naturalWidth', 0);
  await credit.scrollIntoViewIfNeeded();
  const link = credit.getByRole('link', { name: t.images.credit });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await expect(page).toHaveURL('/about');
  await expect(page.getByText(t.about.tmdbImages)).toBeVisible();
});

test('the credit is on the first screen of a laptop after a short list, and waits for the films of a search', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await images(page);
  await save(page, SAVED.slice(0, 2));
  await page.goto('/list');
  const credit = page.getByTestId('film-credit');
  await expect(credit).toBeVisible();
  const [note, foot] = [(await page.locator('.lists > .note').boundingBox())!, (await credit.boundingBox())!];
  expect(foot.y - note.y - note.height).toBeCloseTo(42, 0);
  expect(foot.y + foot.height).toBeLessThanOrEqual(LAPTOP.height);
  await expect(credit).toHaveCSS('border-top-width', '1px');
  await expect(credit).toHaveCSS('padding-top', '20px');
  // Its line and its logo stand under the edges of the content, on every page.
  for (const [path, content] of [['/list', '.library'], ['/search', '.library'], ['/onboarding', '.library'], ['/new-releases', '.masthead']] as const) {
    await page.goto(path);
    await expect(credit).toBeVisible();
    const [over, under] = [(await page.locator(content).first().boundingBox())!, (await credit.boundingBox())!];
    expect.soft([under.x, under.width], path).toEqual([over.x, over.width]);
  }

  await page.route('**/api/v1/search?**', async (route) => {
    await new Promise((done) => setTimeout(done, 700));
    await route.fallback();
  });
  await page.goto('/search');
  await expect(credit).not.toBeInViewport();
  await page.getByRole('searchbox').fill('arrival');
  await expect(searchRow(page, 'Arrival')).toBeVisible();
  await expect(credit).toBeInViewport();
  expect(await shiftInside(page, '.film-credit')).toBe(0);
});

/** The colours of the screen along a line, one point for each 4 px: `[r, g, b]`. */
async function colours(page: Page, from: [x: number, y: number], to: [x: number, y: number]) {
  const [width, height] = [Math.max(to[0] - from[0], 1), Math.max(to[1] - from[1], 1)];
  const shot = (await page.screenshot({ scale: 'css', clip: { x: from[0], y: from[1], width, height } })).toString('base64');
  return page.evaluate(async (shot) => {
    const image = new Image();
    image.src = `data:image/png;base64,${shot}`;
    await image.decode();
    const g = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
    g.drawImage(image, 0, 0);
    const { data } = g.getImageData(0, 0, image.width, image.height);
    return Array.from({ length: Math.ceil(data.length / 16) }, (_, i) => [...data.slice(i * 16, i * 16 + 3)] as [number, number, number]);
  }, shot);
}
/** The night, and the shade of three quarters of it over white. */
const [NIGHT, SHADE_ON_WHITE] = [[9, 10, 24], [71, 71, 82]] as const;
const near = (colour: readonly number[], wanted: readonly number[]) => colour.every((c, i) => Math.abs(c - wanted[i]!) <= 3);

test.describe('the pictures and their shades', () => {
  inTheme('dark');
  test.use({ deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

  test('on a laptop the picture of the open film ends over the other films, which all fit', async ({ page }) => {
    await page.setViewportSize(LAPTOP);
    const now = await images(page);
    await pictured(page, { posters: ALL });
    const under = [];
    for (const picture of ['white', 'black'] as const) {
      now.picture = picture;
      await askMood(page);
      const place = (await showPick(page, 0)).locator('.card-scene');
      await expect(photo(place)).toBeVisible();
      await settled(page);
      const [stage, image] = [(await place.boundingBox())!, (await photo(place).boundingBox())!];
      expect([stage.height, image.height, Math.round(image.width), Math.round(image.x + image.width)]).toEqual([540, 540, 884, 1440]);
      under.push(await colours(page, [LAPTOP.width - 40, 472], [LAPTOP.width - 36, 560]));
    }
    expect(under[0], 'nothing of the picture from y 470').toEqual(under[1]);
    const head = (await page.locator('.pick-thumbs-title').boundingBox())!;
    expect(head.y).toBeGreaterThanOrEqual(476);
    expect(head.y).toBeLessThanOrEqual(480);
    const others = await page.locator('.pick-thumb').filter({ visible: true }).evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    expect(others).toHaveLength(4);
    expect(others.slice(1).map((box, i) => Math.round(box.top - others[i]!.bottom))).toEqual([10, 10, 10]);
    const more = (await page.locator('.picks-more').boundingBox())!;
    expect(more.height).toBe(46);
    expect(more.y + more.height).toBeLessThanOrEqual(LAPTOP.height - 10);
  });

  for (const width of [1000, 1200, 1440, 1920]) {
    test(`the places of the header end left of the middle of the picture at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: LAPTOP.height });
      await images(page);
      await pictured(page);
      await askMood(page);
      const [image, nav] = [(await photo((await showPick(page, 0)).locator('.card-scene')).boundingBox())!, (await page.locator('.site-nav').boundingBox())!];
      // Half a head, and room beside it.
      expect(image.x + image.width / 2 - nav.x - nav.width).toBeGreaterThanOrEqual(64);
    });
  }

  test('on a phone the upper half of the open film has no shade of the page', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await images(page, { picture: 'white' });
    await pictured(page);
    await askMood(page);
    await expect(photo((await showPick(page, 0)).locator('.card-scene'))).toBeVisible();
    await settled(page);
    for (const colour of await colours(page, [60, 172], [330, 173])) expect(near(colour, [255, 255, 255]), String(colour)).toBe(true);
  });

  for (const [viewport, size, skeleton] of [[PHONE, [350, 232], 232], [LAPTOP, [589, 275], 275]] as const) {
    test(`a saved film has one shade over its whole width at ${viewport.width} px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await images(page, { picture: 'white' });
      await save(page, SAVED);
      await page.route('**/api/v1/profile/lists', async (route) => {
        await new Promise((done) => setTimeout(done, 700));
        await route.fallback();
      });
      await page.goto('/list');
      expect((await page.locator('.film-row-skeleton').first().boundingBox())!.height).toBe(skeleton);
      const row = picturedRow(page);
      await expect(photo(row)).toBeVisible();
      await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await settled(page);
      const [box, title] = [(await row.boundingBox())!, (await row.locator('.scene-row-title').boundingBox())!];
      expect([Math.round(box.width), box.height]).toEqual(size);
      if (viewport === LAPTOP) await expect(photo(row)).toHaveCSS('object-position', '50% 0px');
      const across = (y: number) => colours(page, [Math.ceil(box.x) + 1, Math.round(y)], [Math.floor(box.x + box.width) - 1, Math.round(y) + 1]);
      for (const colour of await across(title.y - 16)) expect(near(colour, SHADE_ON_WHITE), `over the title: ${colour}`).toBe(true);
      // Above the shade the picture is as it is.
      for (const colour of await colours(page, [Math.ceil(box.x) + 30, Math.round(title.y) - 84], [Math.floor(box.x + box.width) - 30, Math.round(title.y) - 83])) expect(near(colour, [255, 255, 255]), `the picture: ${colour}`).toBe(true);
      // Clear of the round corners and of the button.
      for (const colour of await colours(page, [Math.ceil(box.x) + 24, Math.round(box.y + box.height) - 8], [Math.ceil(box.x) + 224, Math.round(box.y + box.height) - 7])) expect(near(colour, NIGHT), `under the words: ${colour}`).toBe(true);
    });
  }
});

for (const [viewport, theme] of [[PHONE, 'light'], [PHONE, 'dark'], [LAPTOP, 'light'], [LAPTOP, 'dark']] as const) {
  test.describe(`Taste, ${theme}, ${viewport.width} px`, () => {
    inTheme(theme);
    test.use({ deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

    test('no bright strip of the picture stands between the words of a row and its controls', async ({ page }) => {
      await page.setViewportSize(viewport);
      await images(page, { picture: 'white' });
      await fillProfile(page);
      await page.goto('/onboarding');
      const row = picturedRow(page);
      await expect(photo(row)).toBeVisible();
      await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await settled(page);
      const [box, words, controls] = [(await row.boundingBox())!, (await row.locator('.scene-text').boundingBox())!, (await row.getByTestId('rating-choice').boundingBox())!];
      expect(controls.y).toBeGreaterThan(words.y + words.height);
      // Down the left edge and between the words and the controls, whole night; clear of the round corners.
      for (const colour of await colours(page, [Math.ceil(box.x) + 2, Math.ceil(words.y + words.height)], [Math.ceil(box.x) + 6, Math.round(box.y + box.height) - 24])) expect(near(colour, NIGHT), `beside: ${colour}`).toBe(true);
      const gap = Math.round((words.y + words.height + controls.y) / 2);
      for (const colour of await colours(page, [Math.ceil(box.x) + 2, gap], [Math.floor(box.x + box.width) - 2, gap + 1])) expect(near(colour, NIGHT), `between: ${colour}`).toBe(true);
      // The shade starts with nothing at the top of the row, so the picture there is as it is.
      const [middle, over] = [Math.round(box.x + box.width / 2), Math.ceil(box.y) + 2];
      expect(Math.min(...(await colours(page, [middle, over], [middle + 4, over + 1]))[0]!)).toBeGreaterThan(235);
    });
  });
}

test('on a narrow phone a long word beside the poster stays inside the details', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await images(page);
  let words: { excerpt: string | null; directors: readonly string[] };
  await page.route('**/api/v1/recommend', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const { film } of body.items) Object.assign(film, words, { images: { backdrop: TAG, poster: TAG } });
    await route.fulfill({ response, json: body });
  });
  for (const [size, long] of [
    ['100%', { excerpt: null, directors: ['Apichatpong Weerasethakul'] }],
    ['200%', { excerpt: null, directors: ['Apichatpong Weerasethakul'] }],
    ['100%', { excerpt: `A town named ${'Llanfairpwllgwyngyll'.repeat(3)}.`, directors: ['Bong Joon-ho'] }],
  ] as const) {
    words = long;
    await askMood(page);
    await page.evaluate((value) => void (document.documentElement.style.fontSize = value), size);
    const about = page.locator('.detail-about').filter({ visible: true });
    await expect(about.locator('dd').first()).toHaveText(words.directors[0]!);
    const out = await about.evaluate((el) => {
      const range = document.createRange();
      return [...el.querySelectorAll('.card-excerpt, dd')].map((part) => {
        range.selectNodeContents(part);
        return Math.round(range.getBoundingClientRect().right - el.parentElement!.parentElement!.getBoundingClientRect().right);
      });
    });
    expect(Math.max(...out), `${long.directors[0]}, ${size}`).toBeLessThanOrEqual(0);
  }
});

test('on a phone the words of the detail start beside the poster and go on under it, on a laptop they stand beside it', async ({ page }) => {
  await images(page);
  await pictured(page, { posters: ALL });
  const LONG = 'A linguist reads the signs of the visitors while the world waits. '.repeat(6).trim();
  let excerpt: string | null = LONG;
  await page.route('**/api/v1/recommend', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const { film } of body.items) Object.assign(film, { excerpt, images: { backdrop: TAG, poster: TAG } });
    await route.fulfill({ response, json: body });
  });
  await askMood(page);
  const about = page.locator('.detail-about').filter({ visible: true });
  /** The parts and the lines of the text, read in one step: between two steps the page can scroll or lay itself out again. */
  const measure = async () => {
    await settled(page);
    return about.evaluate((el) => {
      const box = (part: Element) => {
        const { x, y, width, height } = part.getBoundingClientRect();
        return { x, y, width, height };
      };
      const words = document.createRange();
      const text = el.querySelector('.card-excerpt');
      if (text) words.selectNodeContents(text);
      return {
        whole: box(el),
        print: box(el.querySelector('[data-testid="detail-poster"]')!),
        section: box(el.querySelector('.detail-section')!),
        fact: box(el.querySelector('.detail-facts > div')!),
        lines: text ? [...words.getClientRects()].map(({ x, y }) => ({ x, y })) : [],
      };
    });
  };
  const { whole, print, fact, lines } = await measure();
  expect([print.width, print.height].map(Math.round)).toEqual([76, 114]);
  const [beginning, rest] = [lines.filter((line) => line.y < print.y + print.height + 8), lines.filter((line) => line.y >= print.y + print.height + 16)];
  expect(Math.abs(lines[0]!.y - print.y)).toBeLessThanOrEqual(6);
  expect(beginning.length).toBeGreaterThan(3);
  for (const line of beginning) expect(line.x).toBeCloseTo(print.x + 76 + 16, 0);
  expect(rest.length).toBeGreaterThan(1);
  for (const line of rest) expect(line.x).toBeCloseTo(whole.x, 0);
  expect([fact.x, fact.width]).toEqual([whole.x, whole.width]);
  // A short text: the facts start under the poster. No text: they stand beside it.
  for (const [text, x] of [['Two films in one.', 0], [null, 92]] as const) {
    excerpt = text;
    await askMood(page);
    const { whole: box, print: art, fact: first } = await measure();
    expect(first.x - box.x, String(text)).toBeCloseTo(x, 0);
    if (text) expect(first.y - art.y - art.height).toBeCloseTo(16, 0);
    else expect(first.y).toBeCloseTo(art.y, 0);
  }
  await page.setViewportSize(LAPTOP);
  const { print: wide, section: beside } = await measure();
  expect(beside.y).toBeCloseTo(wide.y, 0);
  expect(beside.x).toBeGreaterThan(wide.x + wide.width);
});

test('a phone starts six images before the first act, and the others after it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 4000 });
  await fillProfile(page);
  await page.route('**/api/v1/profile/lists', async (route) => {
    const response = await route.fetch();
    const lists = await response.json();
    const [first] = lists.watchlist;
    lists.watchlist = Array.from({ length: 9 }, (_, i) => ({ ...first, film: { ...first.film, id: `Q${i + 1}`, title: `Film ${i + 1}`, images: { backdrop: TAG } } }));
    await route.fulfill({ response, json: lists });
  });
  const { asked } = await images(page);
  await page.goto('/list');
  const rows = page.getByTestId('list-film');
  await expect(rows).toHaveCount(9);
  await expect(photo(page.locator('body'))).toHaveCount(6);
  await expect(scene(rows)).toHaveCount(3);
  expect(asked).toHaveLength(6);
  await page.keyboard.press('Shift');
  await expect(photo(page.locator('body'))).toHaveCount(9);
  await expect(scene(rows)).toHaveCount(0);
  expect(new Set(asked).size).toBe(9);
  expect(asked).toHaveLength(9);
});

test('images that hang leave connections free, and every box has its scene', async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  await pictured(page, { posters: ALL });
  const { asked } = await images(page, { after: 10_000 });
  await askMood(page);
  const boxes = page.locator('.card-scene .film-art, .pick-thumb .film-art').filter({ visible: true });
  await expect(boxes).toHaveCount(5);
  await expect(boxes.filter({ has: page.locator('img:not(.film-photo)') })).toHaveCount(5, { timeout: 5000 });
  expect(asked, 'of the six connections of a browser').toHaveLength(4);
});

/** The ways an image can fail: there is none, the image host fails, the budget is used up, the file is broken. */
const FAILURES = [['with 404', { status: 404 }], ['with 500', { status: 500 }], ['with 503', { status: 503 }], ['with a broken file', { broken: true }]] as const;
for (const [name, answer] of [['at once', {}], ['after 3 s', { after: 3000 }], ...FAILURES] as const) {
  const fails = FAILURES.some(([failure]) => failure === name);
  test(`nothing moves and no box is empty when an image answers ${name}`, async ({ page }) => {
    const { asked } = await images(page, answer);
    await pictured(page, { posters: ALL });
    await openTaste(page);
    const row = picturedRow(page);
    const settledIn = async (place: Locator) => {
      if (name !== 'at once') {
        await expect(scene(place)).toBeVisible();
        await expect(photo(place)).toHaveCount(0);
      }
      if (fails) await expect(place.locator('.film-photo')).toHaveCount(0);
      else {
        await expect(photo(place)).toBeVisible();
        await expect(scene(place)).toHaveCount(0);
      }
    };
    if (fails) await expect.poll(() => asked.length).toBeGreaterThan(0);
    await settledIn(fails ? page.locator('.scene-row').first() : row);
    expect(await shiftInside(page, '.taste-rows')).toBe(0);
    await askMood(page);
    await Promise.all([page.locator('.card-scene').filter({ visible: true }), page.locator('.pick-thumb-art').first()].map(settledIn));
    expect(await shiftInside(page, '.card-scene, .pick-thumbs')).toBe(0);
    const detail = page.getByTestId('detail-poster').filter({ visible: true });
    await detail.scrollIntoViewIfNeeded();
    await settledIn(detail);
    expect(await shiftInside(page, '.card-list')).toBe(0);
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    if (!fails) return;
    // A second try would come soon after the answer.
    await page.waitForTimeout(1000);
    expect(new Set(asked).size, 'no second try').toBe(asked.length);
  });
}

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of [PHONE, LAPTOP]) {
    test.describe(`${theme}, ${viewport.width} px`, () => {
      inTheme(theme);
      test.use({ viewport, deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

      test('every word over an image has a contrast of 4.5:1 on the pixels behind it', async ({ page }) => {
        test.setTimeout(120_000);
        const now = await images(page);
        await pictured(page, { posters: ALL });
        await openTaste(page);
        await save(page, SAVED);
        for (const picture of ['white', 'black', 'checker', 'face'] as const) {
          now.picture = picture;
          await askMood(page);
          for (const n of [0, 1]) {
            await expect(photo((await showPick(page, n)).locator('.card-scene'))).toBeVisible();
            await settled(page);
            expect.soft(await faint(page), `the open film ${n + 1}, ${picture}`).toEqual([]);
          }
          const about = page.locator('.detail-about').filter({ visible: true });
          await about.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await expect(photo(about)).toBeVisible();
          await settled(page);
          expect.soft(await faint(page, '.detail-about'), `the detail beside its poster, ${picture}`).toEqual([]);
          await page.goto('/search?q=chef');
          await expect(photo(searchRow(page, 'Chef'))).toBeVisible();
          await settled(page);
          expect.soft(await faint(page, '[data-testid="search-film"]'), `a row beside its poster, ${picture}`).toEqual([]);
          for (const path of ['/onboarding', '/list']) {
            await page.goto(path);
            const row = picturedRow(page);
            await expect(photo(row)).toHaveCount(1);
            await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await settled(page);
            expect.soft(await faint(page, '.scene-row:has(.film-photo)'), `a row of ${path}, ${picture}`).toEqual([]);
          }
        }
      });

      test('with text at 200% every word over an image keeps 4.5:1, and no text is cut', async ({ page }) => {
        test.setTimeout(120_000);
        await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = '200%')));
        const now = await images(page);
        await pictured(page, { posters: ALL });
        for (const picture of ['white', 'black', 'checker', 'face'] as const) {
          now.picture = picture;
          await askMood(page);
          const card = await showPick(page, 0);
          await expect(photo(card.locator('.card-scene'))).toBeVisible();
          await settled(page);
          expect.soft(await faint(page), `the open film, ${picture}`).toEqual([]);
          expect.soft(await cutText(page, '.card-film, .detail-about, .folded, .film-credit, .site-nav'), `cut text, ${picture}`).toEqual([]);
          const about = page.locator('.detail-about').filter({ visible: true });
          await about.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
          await expect(photo(about)).toBeVisible();
          await settled(page);
          expect.soft(await faint(page, '.detail-about'), `the detail beside its poster, ${picture}`).toEqual([]);
        }
      });

      test('the credit: its logo as it is, on the night, and each word at 4.5:1', async ({ page }) => {
        await images(page);
        await fillProfile(page);
        await page.goto('/list');
        const credit = page.getByTestId('film-credit');
        await credit.scrollIntoViewIfNeeded();
        await settled(page);
        expect(await faint(page, '.film-credit')).toEqual([]);
        const field = credit.locator('.film-credit-logo');
        const night = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--night').trim());
        await expect(field).toHaveCSS('background-color', await page.evaluate((c) => {
          const probe = document.body.appendChild(document.createElement('i'));
          probe.style.color = c;
          const colour = getComputedStyle(probe).color;
          probe.remove();
          return colour;
        }, night));
        const logo = await field.locator('img').evaluate((img: HTMLImageElement) => ({ shown: img.width / img.height, file: img.naturalWidth / img.naturalHeight, width: img.width, filter: getComputedStyle(img).filter, opacity: getComputedStyle(img).opacity }));
        expect(logo.shown).toBeCloseTo(logo.file, 1);
        expect(logo).toMatchObject({ filter: 'none', opacity: '1' });
        expect(logo.width).toBeLessThan((await page.locator('.wordmark').boundingBox())!.width);
        await expect(credit.locator('p')).toHaveCSS('font-size', '14px');
      });

      test('the open film with an image', async ({ page }) => {
        await images(page);
        await pictured(page);
        await askMood(page);
        const card = await showPick(page, 1);
        await expect(photo(card.locator('.card-scene'))).toBeVisible();
        await settled(page);
        const [box, place] = [(await photo(card.locator('.card-scene')).boundingBox())!, (await card.locator('.card-scene').boundingBox())!];
        expect(box.x + box.width).toBeCloseTo(place.x + place.width, 0);
        expect(box.height).toBeCloseTo(place.height, 0);
        await page.screenshot({ path: test.info().outputPath(`open-film-${theme}-${viewport.width}.png`) });
      });
    });
  }
}

/** The widths on both sides of each change of the layout, up to a large screen. */
const WIDTHS = [320, 360, 639, 640, 768, 999, 1000, 1280, 1680];
for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    inTheme(theme);
    test.use({ deviceScaleFactor: 1, contextOptions: { reducedMotion: 'reduce' } });

    test('at every width the words over an image have 4.5:1', async ({ page }) => {
      test.setTimeout(180_000);
      const now = await images(page);
      await pictured(page);
      await openTaste(page);
      await save(page, SAVED);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 844 });
        for (const picture of ['white', 'black'] as const) {
          now.picture = picture;
          await askMood(page);
          await expect(photo((await showPick(page, 0)).locator('.card-scene'))).toBeVisible();
          await settled(page);
          expect.soft(await faint(page), `the open film, ${picture}, ${width} px`).toEqual([]);
          await page.goto('/list');
          const row = picturedRow(page);
          await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await expect(photo(row)).toHaveCount(1);
          await settled(page);
          expect.soft(await faint(page, '.scene-row:has(.film-photo)'), `a row, ${picture}, ${width} px`).toEqual([]);
        }
      }
    });
  });
}

/** The texts of these parts that their own box or the screen cuts off. */
const cutText = (page: Page, parts: string) =>
  page.evaluate((parts) => {
    const cut: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(parts.split(',').map((part) => `${part} *`).join())) {
      const words = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
      if (!words || !el.checkVisibility() || el.closest('.visually-hidden')) continue;
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      // The area of a letter is higher than a close line; a cut line is out by far more.
      const spare = parseFloat(getComputedStyle(el).fontSize) / 8;
      for (let box: HTMLElement | null = el; box; box = box.parentElement) {
        const frame = box.getBoundingClientRect();
        // Text for a screen reader only stands in a box of one pixel.
        if (frame.width <= 1) break;
        const clipped = box !== document.documentElement && box !== document.body && getComputedStyle(box).overflow !== 'visible' && (text.right > frame.right + 1 || text.bottom > frame.bottom + spare);
        if (clipped || text.right > document.documentElement.clientWidth + 1) {
          cut.push(el.textContent!.trim().slice(0, 40));
          break;
        }
      }
    }
    return cut;
  }, parts);

/** The sizes of these boxes in whole pixels, each size once. */
const sizes = async (boxes: Locator) => {
  await expect(boxes.filter({ visible: true }).first()).toBeVisible();
  return [...new Set(await boxes.evaluateAll((all) => (all as HTMLElement[]).filter((el) => el.checkVisibility()).map((el) => `${Math.round(el.offsetWidth)}x${Math.round(el.offsetHeight)}`)))];
};
/** The film pictures that are decoded: scenes and images, not a logo. */
const decoded = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('.film-art > img')].filter((img) => img.complete && img.naturalWidth > 0).length);
/** The words that lie on a small picture. Words for a screen reader only have a box and no ink. */
const wordsOnPosters = (page: Page) =>
  page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.film-art-thumb')].filter((el) => el.checkVisibility()).map((el) => el.getBoundingClientRect());
    const found: string[] = [];
    const walk = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const parent = walk.currentNode.parentElement!;
      if (!walk.currentNode.textContent!.trim() || !parent.checkVisibility() || parent.closest('.visually-hidden')) continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      for (const r of range.getClientRects()) if (r.width > 1 && boxes.some((b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top)) found.push(walk.currentNode.textContent!);
    }
    return found;
  });

test('every small picture is a portrait of its place and width, whatever the film has', async ({ page }) => {
  test.setTimeout(120_000);
  await images(page);
  await pictured(page, { posters: [0, 2, 4] });
  await fillProfile(page);
  const choice = (w: number) => (w < 379 ? '44x66' : w < 640 ? '52x78' : w < 1000 ? '62x93' : '48x72');
  const row = (w: number) => (w < 360 ? '52x78' : w < 640 ? '60x90' : '68x102');
  const detail = (w: number) => (w < 360 ? '60x90' : w < 1000 ? '76x114' : '104x156');
  const crop = '.film-row-crop';
  for (const [open, places] of [
    [() => askMood(page), [['.pick-thumb-art', choice], ['.detail-poster', detail]]],
    [() => page.goto('/search?q=the'), [[`[data-testid="search-film"] ${crop}`, row], [`[data-testid="search-series"] ${crop}`, row]]],
    [() => page.goto('/you/hidden'), [[crop, row]]],
  ] as const) {
    await page.setViewportSize(PHONE);
    await open();
    for (const width of [320, 360, 390, 640, 999, 1000, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      for (const [place, size] of places) expect.soft(await sizes(page.locator(place)), `${place} at ${width} px`).toEqual([size(width)]);
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${places[0][0]}: sideways at ${width} px`).toBeLessThanOrEqual(width);
      expect.soft(await page.locator('.pick-thumb, .film-row-open, .film-row-action').evaluateAll((all) => all.filter((el) => el.checkVisibility() && Math.min((el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight) < 44).map((el) => el.className)), `targets at ${width} px`).toEqual([]);
      expect.soft(await wordsOnPosters(page), `words on a picture at ${width} px`).toEqual([]);
    }
  }
});

test('of five choices the ones with a poster show it and the others their scene, with no words of their own', async ({ page }) => {
  await images(page);
  await pictured(page, { posters: [0, 2, 4] });
  await askMood(page);
  const choices = page.locator('.pick-thumb-art');
  await expect(photo(choices)).toHaveCount(3);
  await expect(scene(choices)).toHaveCount(2);
  for (const i of [0, 2, 4]) await expect(photo(choices.nth(i))).toHaveCSS('object-fit', 'contain');
  await expect(page.locator('.film-art > img:not([alt=""])')).toHaveCount(0);
});

test('on the shortest phone images push the choices no lower than they were', async ({ page, browser, baseURL }) => {
  const plain = await plainPage(browser, baseURL!);
  await images(page);
  let answer: string | undefined;
  const ends: number[] = [];
  for (const p of [plain, page]) {
    await p.route('**/api/v1/recommend', async (route) => {
      // Both pages get the same five films.
      if (!answer) {
        const body = await (await route.fetch()).json();
        for (const { film } of body.items) film.images = { backdrop: TAG, poster: TAG };
        answer = JSON.stringify(body);
      }
      await route.fulfill({ contentType: 'application/json', body: answer });
    });
    await p.setViewportSize({ width: 320, height: 568 });
    await askMood(p);
    await settled(p);
    const box = (await p.getByTestId('pick-thumbs').boundingBox())!;
    ends.push(box.y + box.height);
  }
  await expect(photo(page.locator('.pick-thumb-art'))).toHaveCount(5);
  expect(ends[1], ends.join(' and ')).toBeLessThanOrEqual(ends[0]!);
  await plain.close();
});

test('with posters the open film, the choices and the way to the new releases stay on the first screen', async ({ page }) => {
  await images(page);
  await pictured(page, { posters: ALL, title: 'Coco' });
  await page.setViewportSize(PHONE);
  await askMood(page);
  const bottom = async (part: Locator) => {
    const box = (await part.filter({ visible: true }).boundingBox())!;
    return box.y + box.height;
  };
  const dock = (await page.locator('.site-nav').boundingBox())!.y;
  await settled(page);
  expect(await bottom(page.locator('[data-action="watchlist"]'))).toBeLessThanOrEqual(480);
  expect(await bottom(page.getByTestId('pick-thumbs'))).toBeLessThanOrEqual(dock);
  const way = page.getByTestId('release-entry').filter({ visible: true });
  if (await way.count()) expect(await bottom(way)).toBeLessThanOrEqual(dock);
  await page.setViewportSize(LAPTOP);
  const others = page.locator('.pick-thumb').filter({ visible: true });
  await expect(others).toHaveCount(4);
  expect(await bottom(others.last())).toBeLessThanOrEqual(LAPTOP.height);
});

for (const viewport of [PHONE, LAPTOP]) {
  for (const deviceScaleFactor of [1, 2, 3]) {
    test.describe(`${viewport.width} px at ${deviceScaleFactor}x`, () => {
      test.use({ viewport, deviceScaleFactor });

      test('the first screen of the picks has five or six film pictures, and the open film asks first', async ({ page }) => {
        const { asked } = await images(page);
        await pictured(page, { posters: ALL, title: 'Coco' });
        await askMood(page);
        // The second page asks for its picks itself, so nobody has done anything before them.
        for (const time of ['a mood', 'films like one']) {
          await expect(photo(page.locator('.card-scene').filter({ visible: true }))).toBeVisible();
          await expect(photo(page.locator('.pick-thumb-art').filter({ visible: true }))).toHaveCount(viewport === PHONE ? 5 : 4);
          await page.waitForLoadState('networkidle');
          expect.soft(await decoded(page), time).toBeGreaterThanOrEqual(5);
          expect.soft(await decoded(page), time).toBeLessThanOrEqual(6);
          expect.soft(asked.length, `${time}: requests`).toBeLessThanOrEqual(6);
          expect.soft(asked[0], time).toContain('/backdrop/');
          asked.length = 0;
          if (time === 'a mood') await page.goto('/?like=Q20382729');
        }
      });
    });
  }
}

test('the detail asks for its poster when it is open and on the screen, and has no gap without one', async ({ page }) => {
  const { asked } = await images(page);
  await page.setViewportSize(LAPTOP);
  await page.goto('/search?q=chef');
  const chef = searchRow(page, 'Chef');
  await expect(photo(chef)).toBeVisible();
  // The row shows the small file and the detail the large one.
  const large = () => asked.filter((a) => a.includes('/poster/w342')).length;
  expect(large()).toBe(0);
  await openRow(chef);
  await expect(photo(chef.getByTestId('detail-poster'))).toBeVisible();
  expect(large()).toBe(1);

  await page.goto('/search?q=arrival');
  const arrival = searchRow(page, 'Arrival');
  await openRow(arrival);
  const words = arrival.locator('.card-excerpt');
  await expect(words).toBeVisible();
  await expect(arrival.getByTestId('detail-poster')).toHaveCount(0);
  const [text, section] = await Promise.all([words, arrival.locator('.detail-section', { has: page.locator('.card-excerpt') })].map(async (part) => (await part.boundingBox())!));
  expect(text!.x).toBeCloseTo(section!.x, 0);
  expect(asked.filter((a) => a.includes('Q20382729/poster'))).toEqual([]);

  await page.setViewportSize(PHONE);
  await pictured(page, { posters: ALL });
  await askMood(page);
  const poster = page.getByTestId('detail-poster').filter({ visible: true });
  await expect(photo(page.locator('.pick-thumb-art'))).toHaveCount(5);
  await expect(poster.locator('img')).toHaveCount(0);
  await poster.scrollIntoViewIfNeeded();
  await expect(photo(poster)).toBeVisible();
  await page.getByTestId('card-more').filter({ visible: true }).click();
  await expect(pickCards(page).filter({ visible: true }).getByTestId('detail-poster')).toBeHidden();
});

/** The server without a token. */
function plainAddress(baseURL: string) {
  const plain = new URL(baseURL);
  plain.port = String(Number(plain.port) - 1);
  return plain.origin;
}
/** A page of the server without a token. */
const plainPage = (browser: Browser, baseURL: string) => browser.newPage({ baseURL: plainAddress(baseURL) });

/** The requests of this page to any other address than its own. */
function outside(page: Page, baseURL: string) {
  const found: string[] = [];
  page.on('request', (r) => /^(https?|wss?):/.test(r.url()) && new URL(r.url()).host !== new URL(baseURL).host && found.push(r.url()));
  return found;
}

/** The lists of new releases of the server without a token: its day is today, and the images server has a fixed one. Each catalogue film gets a poster. */
async function releases(page: Page, baseURL: string, profile = {}) {
  const other = await request.newContext({ baseURL: plainAddress(baseURL) });
  if (Object.keys(profile).length) {
    await startProfile({ request: other });
    expect((await other.patch('/api/v1/profile', { data: profile })).ok()).toBe(true);
  }
  await page.route('**/api/v1/profile/fresh?**', async (route) => {
    const list = await (await other.get(`/api/v1/profile/fresh${new URL(route.request().url()).search}`)).json();
    for (const { film } of list.items) if (film) film.images = { poster: TAG, backdrop: TAG };
    await route.fulfill({ json: list });
  });
}
const filmsOf = (asked: string[]) => [...new Set(asked.map((a) => a.match(/film-images\/(Q\d+)\//)![1]!))].sort();
/** The new releases of the fixtures that the catalogue has: Arrival, Perfect Days and Paddington 2. */
const TITLES: Record<string, string> = { Q117663112: 'Perfect Days', Q20382729: 'Arrival', Q27590871: 'Paddington 2' };
const JOINED = Object.keys(TITLES);
const release = (page: Page, title: string) => page.getByTestId('release-row').filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) });

test('a new release shows the poster of its catalogue film, and any other film its scene without a request', async ({ page, baseURL }) => {
  const { asked } = await images(page);
  await releases(page, baseURL!);
  await page.goto('/');
  await expect(page.getByTestId('release-row').first()).toBeAttached();
  await page.waitForLoadState('networkidle');
  expect(asked.filter((a) => a.includes('/poster/')), 'before the shelf').toEqual([]);
  await page.getByTestId('release-shelf').scrollIntoViewIfNeeded();
  await release(page, 'Arrival').scrollIntoViewIfNeeded();
  await expect(photo(release(page, 'Arrival').locator('.film-row-crop'))).toBeVisible();

  asked.length = 0;
  await page.goto('/new-releases');
  for (const title of ['Arrival', 'Perfect Days', 'Paddington 2', 'The Lantern Ferry']) {
    const row = release(page, title);
    await row.scrollIntoViewIfNeeded();
    await expect((title === 'The Lantern Ferry' ? scene : photo)(row.locator('.film-row-crop'))).toBeVisible();
  }
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForLoadState('networkidle');
  expect(filmsOf(asked)).toEqual(JOINED);
  expect(await sizes(page.locator('.film-row-crop'))).toEqual(['60x90']);

  // The cover of the open film stands in its row, so its detail does not repeat it.
  await openRow(release(page, 'Arrival'));
  await expect(release(page, 'Arrival').locator('.card-excerpt')).toBeVisible();
  await expect(page.getByTestId('detail-poster')).toHaveCount(0);
  await page.setViewportSize(LAPTOP);
  await expect(page.getByTestId('release-pane').locator('.card-excerpt')).toBeVisible();
  await expect(page.getByTestId('detail-poster')).toHaveCount(0);
  await page.setViewportSize(PHONE);

  asked.length = 0;
  await page.goto('/new-releases?view=soon');
  await expect(page.getByTestId('release-row').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(asked).toEqual([]);
});

test('a film that a young profile may not see sends no request for its image', async ({ page, baseURL }) => {
  const { asked } = await images(page);
  await releases(page, baseURL!, { birthYear: new Date().getUTCFullYear() - 8 });
  await page.goto('/new-releases');
  await expect(page.getByRole('heading', { name: 'No new release fits your profile now.' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('release-row')).toHaveCount(0);
  expect(asked).toEqual([]);
});

for (const [who, profile, seen, hidden] of [
  ['a viewer of 12', { birthYear: new Date().getUTCFullYear() - 12 }, ['Paddington 2'], ['Arrival']],
  ['the answer "Kids"', { about: { ...EMPTY_ABOUT, watchWith: ['kids'] } }, ['Paddington 2'], ['Arrival', 'Perfect Days']],
  ['a viewer of 15 and a film for adults', { birthYear: new Date().getUTCFullYear() - 15 }, ['Arrival', 'Paddington 2', 'Perfect Days'], ['The Lantern Ferry']],
] as const) {
  test(`new releases for ${who}: a hidden film sends no request and leaves no gap`, async ({ page, baseURL }) => {
    const { asked } = await images(page);
    await releases(page, baseURL!, profile);
    for (const path of ['/new-releases', '/']) {
      asked.length = 0;
      await page.goto(path);
      const rows = page.getByTestId('release-row');
      await expect(rows.first()).toBeAttached();
      await rows.last().scrollIntoViewIfNeeded();
      for (const title of seen) {
        await release(page, title).scrollIntoViewIfNeeded();
        await expect(photo(release(page, title).locator('.film-row-crop'))).toBeVisible();
      }
      for (const title of hidden) await expect(page.getByText(title, { exact: true })).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      const shown = await rows.locator('h3').allTextContents();
      const posters = filmsOf(asked.filter((a) => a.includes('/poster/')));
      expect(posters, path).toEqual(JOINED.filter((id) => shown.includes(TITLES[id]!)));
      expect(filmsOf(asked).filter((id) => !shown.includes(TITLES[id]!) && JOINED.includes(id)), path).toEqual([]);
      // One place in the list for each film on it, each as far from the next.
      const gaps = await rows.evaluateAll((all) => all.slice(1).map((el, i) => Math.round(el.getBoundingClientRect().top - all[i]!.getBoundingClientRect().bottom)));
      expect(new Set(gaps).size, `${path}: ${gaps}`).toBeLessThanOrEqual(1);
      expect(await rows.first().evaluate((el) => el.parentElement!.children.length), path).toBe(shown.length);
    }
  });
}

test('the last of three films keeps its own picture, and each box has one', async ({ page }) => {
  await images(page, { after: 700 });
  await pictured(page, { posters: ALL });
  await askMood(page);
  const thumbs = page.getByTestId('pick-thumbs').getByRole('button');
  for (const n of [1, 2, 3]) await thumbs.nth(n).click();
  const place = page.locator('.card-scene').filter({ visible: true });
  await expect(photo(place)).toBeVisible();
  await expect(photo(page.locator('.pick-thumb-art'))).toHaveCount(5);
  await page.waitForLoadState('networkidle');
  const own = filmsOf([(await photo(page.locator('.pick-thumb-art').nth(3)).getAttribute('src'))!]);
  expect(filmsOf([(await photo(place).getAttribute('src'))!])).toEqual(own);
  await expect.poll(() => page.locator('.film-art').evaluateAll((all) => all.filter((el) => el.querySelectorAll('img').length > 1).length)).toBe(0);
  expect(await shiftInside(page, '.card-scene, .pick-thumbs')).toBe(0);
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test.describe(`motion: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } });
    test('an image fades in only when motion is welcome', async ({ page }) => {
      await images(page);
      await pictured(page);
      await askMood(page);
      const image = photo(page.locator('.card-scene').filter({ visible: true }));
      await expect(image).toBeVisible();
      await expect(image).toHaveCSS('animation-name', reducedMotion === 'reduce' ? 'none' : 'photo-in');
      await expect(image).toHaveCSS('opacity', '1');
    });
  });
}

test('another theme asks for no image again', async ({ page }) => {
  const { asked } = await images(page);
  await pictured(page, { posters: ALL });
  await askMood(page);
  await expect(photo(page.locator('.pick-thumb-art'))).toHaveCount(5);
  await page.waitForLoadState('networkidle');
  // The tap on the button is an act, which may start images that waited. They come first.
  await page.keyboard.press('Shift');
  await page.waitForLoadState('networkidle');
  const before = asked.length;
  const theme = await page.locator('html').getAttribute('data-theme');
  await page.getByTestId('theme-button').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', theme!);
  await page.waitForLoadState('networkidle');
  await expect(photo(page.locator('.card-scene').filter({ visible: true }))).toBeVisible();
  expect(asked).toHaveLength(before);
});

test('pictures add no stop and no name, and the credit link has both', async ({ page }) => {
  await images(page);
  await pictured(page, { posters: ALL });
  await askMood(page);
  await expect(photo(page.locator('.pick-thumb-art'))).toHaveCount(5);
  await expect(page.locator('.film-art :is(a, button, [tabindex]), .film-art[tabindex], .film-art [title], .film-art [aria-label]')).toHaveCount(0);
  await expect(page.locator('main').getByRole('img', { name: /poster|backdrop/i })).toHaveCount(0);
  const link = page.getByRole('link', { name: t.images.credit, exact: true });
  await page.keyboard.press('Tab');
  await link.focus();
  await expect(link).toHaveCSS('outline-style', 'solid');
  expect(await link.evaluate((el) => parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThanOrEqual(2);
});

test('with the real route and an image host that fails, the pages keep their scenes and it asks once', async ({ page, baseURL }) => {
  const away = outside(page, baseURL!);
  const answers: Array<{ address: string; status: number }> = [];
  page.on('response', (r) => r.url().includes('/film-images/') && answers.push({ address: r.url(), status: r.status() }));
  await fillProfile(page);
  await save(page, SAVED);
  for (const path of ['/list', '/search?q=the']) {
    answers.length = 0;
    await page.goto(path);
    await expect.poll(() => answers.length).toBeGreaterThan(0);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);
    expect(answers.filter((a) => a.status < 400), path).toEqual([]);
    expect(new Set(answers.map((a) => a.address)).size, path).toBe(answers.length);
    await expect(page.locator('.film-photo')).toHaveCount(0);
    await expect(scene(page.locator('main')).first()).toBeVisible();
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
  }
  expect(away).toEqual([]);
});

test('without a token no page asks for an image or shows the credit', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const page = await plainPage(browser, baseURL!);
  const { asked } = await images(page);
  const away = outside(page, plainAddress(baseURL!));
  const logos: string[] = [];
  page.on('request', (r) => r.url().includes('tmdb-logo') && logos.push(r.url()));
  await fillProfile(page);
  for (const route of CONSUMER_ROUTES) {
    await openRoute(page, route);
    await expect(page.getByTestId('film-credit')).toHaveCount(0);
    await expect(page.locator('.film-photo, .credited-page, .detail-poster')).toHaveCount(0);
  }
  await askMood(page);
  await expect(scene(page.locator('.card-scene').filter({ visible: true }))).toBeVisible();
  // The small pictures keep the shape they had before film images.
  const crops = () => sizes(page.locator('.film-row-crop'));
  await page.setViewportSize(PHONE);
  expect(await sizes(page.locator('.pick-thumb-art'))).toEqual(['63x53']);
  await page.setViewportSize(LAPTOP);
  expect(await sizes(page.locator('.pick-thumb-art'))).toEqual(['116x61']);
  await page.goto('/you/hidden');
  expect(await crops()).toEqual(['126x88']);
  await page.setViewportSize(PHONE);
  expect(await crops()).toEqual(['86x78']);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/new-releases');
  await expect(page.locator('.film-row-main').first()).toHaveCSS('min-height', '90px');
  expect([...asked, ...logos, ...away]).toEqual([]);
  await page.close();
});
