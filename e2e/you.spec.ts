import { t } from '../src/i18n/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { aboutShort } from '../src/components/about-sentence.ts';
import { EMPTY_ABOUT } from '../src/server/about-answers.ts';
import { fillProfile } from './consumer-routes.ts';
import { settled } from './paint.ts';

const you = (page: Page) => page.getByTestId('you');
const ROWS = ['you-about', 'you-hidden', 'you-data', 'you-app'];

/** Every row has a value under its name. */
async function expectValues(page: Page) {
  for (const id of ROWS) await expect(page.getByTestId(id).locator('.link-row-value')).toHaveText(/\S/);
}

test('an empty profile has a value in every row', async ({ page }) => {
  await page.goto('/you');
  await expect(you(page)).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('you-rated')).toHaveText('0');
  await expectValues(page);
  await expect(page.getByTestId('you-hidden')).toContainText(t.you.hidden(0));
  // Dark for a new visitor, whatever the device prefers.
  await expect(page.getByTestId('appearance').getByRole('radio', { name: t.theme.dark })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('a filled profile shows its present values, and each screen inside has a way back', async ({ page }) => {
  await fillProfile(page);
  expect((await page.request.patch('/api/v1/profile', { data: { birthYear: 1964 } })).ok()).toBe(true);
  await page.goto('/you');
  await expect(page.getByTestId('you-rated')).toHaveText('5');
  await expect(page.getByTestId('you-loved')).toHaveText('2');
  // 86 + 103 + 113 + 155 + 116 = 573 minutes.
  await expect(page.getByTestId('you-time')).toHaveText('9 h 33 min');
  await expect(page.getByTestId('you-about')).toContainText('Born 1964');
  await expect(page.getByTestId('you-hidden')).toContainText(t.you.hidden(1));
  await expectValues(page);
  for (const [open, url] of [
    [page.getByRole('link', { name: t.you.stats }), /\/stats$/],
    [page.getByTestId('you-about'), /\/onboarding\?about=edit$/],
    [page.getByTestId('you-hidden'), /\/you\/hidden$/],
    [page.getByTestId('you-data'), /\/you\/data$/],
    [page.getByTestId('you-app'), /\/about$/],
  ] as const) {
    await open.click();
    await expect(page).toHaveURL(url);
    await expect(page.locator('.site-nav [aria-current="page"]')).toHaveText(t.nav.you);
    await page.getByTestId('back-link').click();
    await expect(page).toHaveURL(/\/you$/);
  }
});

test('Light changes the theme at once and a reload keeps it; System gives it back to the device', async ({ page }) => {
  await page.goto('/you');
  const root = page.locator('html');
  const themeColors = () => page.locator('meta[name="theme-color"]').evaluateAll((els) => new Set(els.map((el) => (el as HTMLMetaElement).content)).size);
  await page.getByRole('radio', { name: t.theme.light, exact: true }).check();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('radio', { name: t.theme.light, exact: true })).toBeChecked();
  // The browser's own bar follows the choice on every screen, not only on this one.
  await page.goto('/list');
  await expect.poll(themeColors).toBe(1);
  await page.goto('/you');
  await page.getByRole('radio', { name: t.theme.system, exact: true }).check();
  await expect(root).not.toHaveAttribute('data-theme', /./);
  expect(await themeColors()).toBe(2);
  await page.reload();
  await expect(page.getByRole('radio', { name: t.theme.system, exact: true })).toBeChecked();
  await expect(root).not.toHaveAttribute('data-theme', /./);
});

test('the button in the header changes the theme on every screen, and the choice on You agrees', async ({ page }) => {
  await page.goto('/you');
  const root = page.locator('html');
  const choice = (name: string) => page.getByTestId('appearance').getByRole('radio', { name });
  await page.getByRole('button', { name: t.theme.toLight }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(choice(t.theme.light)).toBeChecked();
  await page.goto('/list');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: t.theme.toDark }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.goto('/you');
  await expect(choice(t.theme.dark)).toBeChecked();
});

test('a failed request keeps the rows and offers Try again', async ({ page }) => {
  await page.route('**/api/v1/profile', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.goto('/you');
  const error = page.getByTestId('you-error');
  await expect(error).toBeVisible();
  await expect(page.getByTestId('you-rated')).toContainText(t.you.failedValue);
  await expect(page.getByTestId('you-loved')).toHaveText('0');
  await expectValues(page);
  await expect(page.getByTestId('you-hidden')).toContainText(t.you.failedValue);
  await page.unroute('**/api/v1/profile');
  await error.getByRole('button').click();
  await expect(you(page)).toHaveAttribute('data-state', 'ready');
});

test('the numbers and the badges wait for requests of their own, and each has its own Try again', async ({ page }) => {
  for (const path of ['stats', 'badges']) await page.route(`**/api/v1/${path}`, (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.goto('/you');
  await expect(you(page)).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('you-rated')).toHaveText('0');
  for (const id of ['you-loved', 'you-time']) await expect(page.getByTestId(id)).toContainText(t.you.failedValue);
  await expectValues(page);
  await expect(page.getByRole('link', { name: t.you.stats })).toBeVisible();
  for (const [path, error, ready] of [['stats', 'you-stats-error', 'you-time'], ['badges', 'you-badges-error', 'badges']] as const) {
    await page.unroute(`**/api/v1/${path}`);
    await page.getByTestId(error).getByRole('button').click();
    await expect(page.getByTestId(ready)).toBeVisible();
    await expect(page.getByTestId(error)).toHaveCount(0);
  }
  await expect(page.getByTestId('you-loved')).toHaveText('0');
});

test('six badges show at once, the earned and the closest first, and "Show all" opens the rest', async ({ page }) => {
  await fillProfile(page);
  await page.goto('/you');
  const badges = page.getByTestId('badge');
  await expect(badges).toHaveCount(6);
  await expect(badges.first().getByTestId('badge-progress')).toHaveText(/^[1-9]\/10$/);
  await page.getByTestId('badges').getByRole('button').click();
  expect(await badges.count()).toBeGreaterThan(6);
  await page.getByRole('button', { name: t.badges.showFewer }).click();
  await expect(badges).toHaveCount(6);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1290, height: 800 }]) {
  test(`with the keyboard "Show all" goes to the first new badge at ${viewport.width} px, and "Show fewer" back to its button`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await fillProfile(page);
    await page.goto('/you');
    await expect(page.getByTestId('badge')).toHaveCount(6);
    const toggle = page.getByTestId('badges').getByRole('button');
    await toggle.focus();
    await page.keyboard.press('Enter');
    const seventh = page.getByTestId('badge').nth(6);
    await expect(seventh).toBeFocused();
    await expect(seventh).toHaveAttribute('tabindex', '-1');
    await expect(seventh).toBeInViewport({ ratio: 1 });
    await expect(seventh).not.toHaveCSS('outline-style', 'none');
    await page.keyboard.press('Tab');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('badge')).toHaveCount(6);
    await expect(toggle).toBeFocused();
    await expect(toggle).toBeInViewport({ ratio: 1 });
  });
}

test('with the mouse the first new badge takes the focus without a ring', async ({ page }) => {
  await fillProfile(page);
  await page.goto('/you');
  await expect(page.getByTestId('badge')).toHaveCount(6);
  await page.getByTestId('badges').getByRole('button').click();
  const seventh = page.getByTestId('badge').nth(6);
  await expect(seventh).toBeFocused();
  await expect(seventh).toHaveCSS('outline-style', 'none');
});

for (const width of [320, 390, 1000, 1440]) {
  test(`long answers of "About you" take two lines at ${width} px, and are whole for a screen reader`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fillProfile(page);
    const about = { ...EMPTY_ABOUT, lovedGenres: ['documentary', 'animation', 'fantasy'], watchWith: ['alone', 'partner', 'kids'] } as const;
    expect((await page.request.patch('/api/v1/profile', { data: { birthYear: 1987, about } })).ok()).toBe(true);
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/api/v1/profile', async (route) => { await held; await route.continue(); });
    await page.goto('/you');
    await settled(page);
    const tops = () => page.locator('.link-row, .you-theme').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    const before = await tops();
    release();
    const whole = aboutShort(1987, { ...about, lovedGenres: [...about.lovedGenres], watchWith: [...about.watchWith] });
    await expect(page.getByTestId('you-about')).toHaveAccessibleName(new RegExp(whole.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await settled(page);
    expect(await tops()).toEqual(before);
  });
}

for (const width of [360, 1120, 1280, 1290, 1300, 1365, 1440]) {
  test(`the longest texts of earned badges move nothing at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const badges = ['classics', '2000s', 'romance', 'animation', '1990s', 'documentary'].map((themeId) => ({ themeId, kind: 'loved', count: 10, goal: 10, earned: true }));
    await page.route('**/api/v1/badges', async (route) => { await held; await route.fulfill({ json: badges }); });
    await page.goto('/you');
    await expect(you(page)).toHaveAttribute('data-state', 'ready');
    // The room that the scrollbar of a computer takes from the page.
    if (width >= 1290) await page.addStyleTag({ content: 'html { padding-right: 17px }' });
    await settled(page);
    const list = async () => (await page.locator('.badges-list').boundingBox())!.height;
    const before = await list();
    release();
    await expect(page.getByTestId('badge')).toHaveCount(6);
    await settled(page);
    expect(await list()).toBe(before);
  });
}

for (const width of [320, 390, 640, 1000, 1440]) {
  test(`nothing on You moves when its answers come at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fillProfile(page);
    expect((await page.request.patch('/api/v1/profile', { data: { birthYear: 1987, about: { ...EMPTY_ABOUT, lovedGenres: ['fantasy'], watchWith: ['alone'] } } })).ok()).toBe(true);
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/api\/v1\/(profile|stats|badges)$/, async (route) => { await held; await route.continue(); });
    await page.goto('/you', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('badges-loading')).toBeVisible();
    await settled(page);
    const tops = () => page.locator('.you-metrics, .badges, .badges-list, .badges > .button, .you-lists, .link-row, .you-theme').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    const before = await tops();
    release();
    await expect(page.getByTestId('badge').first()).toBeVisible();
    await expect(page.getByTestId('you-time')).toHaveText('9 h 33 min');
    await settled(page);
    expect(await tops()).toEqual(before);
    // Side by side on a wide window, one under the other on a narrow one.
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const [lists, summary] = [await box('.you-lists'), await box('.you-summary')];
    if (width < 1000) expect(lists.y).toBeGreaterThan(summary.y + summary.height);
    else expect(summary.x).toBeGreaterThan(lists.x + lists.width);
  });
}
