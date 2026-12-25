import { t } from '../src/i18n/index.ts';
import { expect, test } from '@playwright/test';

/** The sentences the detail reasons can be (src/i18n/en.ts, `reasons`). */
const DETAILS = [
  /^Close to .+, which you loved\.$/,
  /^In the spirit of .+\.$/,
  /^Like .+, but .+\.$/,
  /^Fits “.+”(: .+)?\.$/,
  /^What you asked for: .+\.$/,
  /^Close to what you described\.$/,
  /^\d+ min, inside your \d+-minute limit\.$/,
  /^A lesser-known film\.$/,
];
const feel = Object.values(t.axes).flatMap((axis) => Object.values(axis)).join('|');
/** The other sentences a card line can be. */
const CARD_LINES = [
  new RegExp(`^(${feel})( tone| pace)? and (${feel})( tone| pace)?(, as you asked)?\\.$`, 'i'),
  /^An? (\d+-minute )?[a-z -]+( from \d{4})?\.$/,
  /^From \d{4}, an? .+\.$/,
];

test('with no keys set, the whole flow runs on templates, shows no TMDB notice and logs no errors', async ({ page, baseURL }) => {
  const errors: string[] = [];
  const outside: string[] = [];
  // The browser logs the one refused save after which the profile starts.
  let firstSaves = 0;
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (m.text().includes('409') && m.location().url.endsWith('/api/v1/reactions')) firstSaves++;
    else errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (!r.url().startsWith(baseURL!) && !r.url().startsWith('data:')) outside.push(r.url());
  });

  await page.goto('/');
  await page.getByLabel(t.tonight.textLabel).fill('a funny film for two');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('list', { name: t.tonight.understood })).toContainText('As a couple');
  const lines = await page.locator('.card-reasons li').allTextContents();
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    const text = line.replace(/^Why this film/, '').trim();
    expect([...DETAILS, ...CARD_LINES].some((re) => re.test(text)), text).toBe(true);
  }

  await expect(page.getByTestId('film-why')).toHaveCount(await cards.count());
  const whys = (await page.getByTestId('film-why').allTextContents()).map((why) => why.replace(t.card.whyIntro, '').trim());
  for (const why of whys) expect([...DETAILS, ...CARD_LINES].some((re) => re.test(why)), why).toBe(true);
  expect(new Set(whys).size).toBe(whys.length);

  await page.getByTestId('request-change').click();
  await page.getByLabel(t.tonight.textLabel).fill('like Arrival but lighter');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(page.getByRole('list', { name: t.tonight.understood })).toContainText('Close to Arrival');
  await expect(page.getByText('Close to what you described')).toHaveCount(0);

  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/reactions') && r.request().method() === 'POST' && r.ok());
  await cards.first().getByRole('button', { name: t.actions.watchlist }).click();
  await saved;
  expect(firstSaves).toBe(1);

  for (const path of ['/search?q=the', '/list', '/history', '/onboarding', '/about']) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.getByText(/TMDB/)).toHaveCount(0);
    await expect(page.locator('img[src*="tmdb" i]')).toHaveCount(0);
  }
  await expect(page.getByTestId('credit-tmdb')).toHaveCount(0);

  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
});
