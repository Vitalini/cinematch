import { t } from '../src/i18n/index.ts';
import { expect, test } from '@playwright/test';

/** Every line a reason template can write (src/i18n/en.ts, `reasons`). */
const TEMPLATES = [
  /^Close to .+, which you loved$/,
  /^In the spirit of .+$/,
  /^Like .+, but .+$/,
  /^Fits ‘.+’(: .+)?$/,
  /^Matches what you asked for: .+$/,
  /^Close to what you described$/,
  /^\d+% critic score(, \d+ award wins?)?$/,
  /^\d+ award wins?$/,
  /^\d+ min, inside your \d+-minute limit$/,
  /^A lesser-known pick$/,
  /^A strong all-round match for tonight$/,
];

test('with no keys set, the whole flow runs on templates, shows no TMDB notice and logs no errors', async ({ page, baseURL }) => {
  const errors: string[] = [];
  const outside: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (!r.url().startsWith(baseURL!) && !r.url().startsWith('data:')) outside.push(r.url());
  });

  await page.goto('/');
  await page.getByTestId('filters-toggle').click();
  await page.getByLabel(t.tonight.textLabel).fill('a funny film for two');
  await page.getByRole('button', { name: 'Find films' }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('list', { name: 'Understood' })).toContainText('As a couple');
  for (const card of await cards.all()) await card.getByTestId('card-more').click();
  const lines = await page.locator('.card-reasons li').allTextContents();
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    const text = line.replace(/^Why this film/, '').trim();
    expect(TEMPLATES.some((re) => re.test(text)), text).toBe(true);
  }

  await expect(page.getByTestId('film-why')).toHaveCount(await cards.count());
  for (const why of await page.getByTestId('film-why').allTextContents()) {
    const parts = why.replace(t.card.whyIntro, '').trim().split(t.reasons.part);
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) {
      const feel: string[] = Object.values(t.axes).flatMap((axis) => Object.values(axis));
      const words = part.toLowerCase().split(t.reasons.and);
      expect(TEMPLATES.some((re) => re.test(part)) || part.startsWith(t.reasons.directedBy('')) || words.every((word) => feel.includes(word)), part).toBe(true);
    }
  }

  await page.getByLabel(t.tonight.textLabel).fill('like Arrival but lighter');
  await page.getByRole('button', { name: 'Find films' }).click();
  await expect(page.getByRole('list', { name: 'Understood' })).toContainText('Like Arrival');
  await expect(page.getByText('Close to what you described')).toHaveCount(0);

  await cards.first().getByRole('button', { name: 'Add to list' }).click();
  await expect(page.getByTestId('toast')).toContainText('Added');

  for (const path of ['/similar', '/list', '/history', '/onboarding', '/about']) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.getByText(/TMDB/)).toHaveCount(0);
    await expect(page.locator('img[src*="tmdb" i]')).toHaveCount(0);
  }
  await expect(page.getByTestId('credit-tmdb')).toHaveCount(0);

  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
});
