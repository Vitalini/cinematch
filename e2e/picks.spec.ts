import { t } from '../src/i18n/index.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { showAllFilms, tasteRows } from './taste.ts';

/** What a pick card shows, in reading order. */
const PARTS = ['.card-facts', '.card-name', '.card-feel', '.card-why', '.card-credits', '.card-actions', '.card-more'];

/** The parts of a card sorted by their place in the document. */
const partsInOrder = (card: Locator) =>
  card.evaluate((el, parts) => [...el.querySelectorAll(parts.join(','))].map((node) => parts.find((p) => node.matches(p))), PARTS);

test('a first visit goes through onboarding, then a mood gives five cards with reasons', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('first-run')).toBeVisible();
  await page.getByRole('link', { name: 'Teach it your taste' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByTestId('about-step').getByTestId('about-skip').click();

  const rows = tasteRows(page);
  await showAllFilms(page);
  const loved: string[] = [];
  for (let i = 0; i < 10; i++) {
    const verdict = i < 5 ? t.rating.loved : i < 8 ? t.rating.not_for_me : t.rating.ok;
    if (i < 5) loved.push((await rows.nth(i).getByRole('heading').textContent())!);
    await rows.nth(i).getByRole('radio', { name: verdict, exact: true }).click();
  }
  await expect(page.getByTestId('progress')).toHaveText(`10 ${t.onboarding.total(10)}`);
  await page.getByTestId('onboarding-continue').click();

  await expect(page).toHaveURL(/\/$/);
  // Five loved and three disliked films shape taste; OK ratings do not.
  await expect(page.getByText(t.tonight.tasteNote(8))).toBeVisible();
  // The note explains why OK ratings do not shape taste.
  await expect(page.getByTestId('taste-neutral')).toHaveText(t.tonight.tasteNeutral);
  await expect(page.getByTestId('first-run')).toBeHidden();

  await page.getByRole('button', { name: /^Cozy/ }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards).toHaveCount(5);
  for (const card of await cards.all()) {
    // The title stands on its colour block: no cover, and no letter in place of one.
    await expect(card.locator('img')).toHaveCount(0);
    expect(await partsInOrder(card)).toEqual(PARTS);
    expect(await card.getByTestId('film-why').evaluate((el) => getComputedStyle(el).fontSize)).toBe('18px');
    // The line opens with a visually hidden "Why this film: "; the reason itself follows it.
    await expect(card.getByTestId('film-why')).toHaveText(new RegExp(`^${t.card.whyIntro}\\S`));
    expect(loved).not.toContain(await card.getByRole('heading', { level: 3 }).textContent());
  }
});

// The `dated` project runs this on the server whose request day is 2024-06-01; the server without a
// fixed day listens on the port before it.
test('a request day changes no pick, and a fresh film among the picks carries the mark @dated', async ({ page, baseURL }) => {
  const cards = page.getByTestId('film-card');
  const picks = async (origin: string) => {
    await page.goto(origin);
    await page.getByRole('button', { name: new RegExp(`^${t.moods.calm_beautiful.label}`) }).click();
    await expect(cards).toHaveCount(5);
    return cards.getByRole('heading', { level: 3 }).allTextContents();
  };
  const undated = new URL(baseURL!);
  undated.port = String(Number(undated.port) - 1);
  expect(await picks(baseURL!)).toEqual(await picks(undated.href));

  await page.goto(baseURL!);
  await page.getByLabel('Or in your own words').fill('a drama from 2023');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  const fresh = cards.filter({ has: page.getByRole('heading', { name: 'Perfect Days' }) });
  await expect(fresh.locator('.card-facts')).toContainText('2023 · ', { timeout: 30_000 });
  await expect(fresh.locator('.card-fresh')).toHaveText(t.card.fresh);
  await expect(cards.filter({ hasText: t.card.fresh })).toHaveCount(1);
});

test('free text with a runtime limit returns films inside the limit', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: 'Up to 120 min' }).check();
  await page.getByLabel('Or in your own words').fill('a dark thriller');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('list', { name: t.tonight.understood })).toContainText('Genre: Thriller');
  for (const meta of await page.locator('.card-facts').allTextContents()) {
    expect(Number(meta.match(/(\d+) min/)![1])).toBeLessThanOrEqual(120);
  }
});

test('the About page credits Wikipedia and Wikidata and shows no TMDB notice', async ({ page }) => {
  await page.goto('/about');
  await expect(page.getByTestId('credit-wikipedia')).toContainText('CC BY-SA 4.0');
  await expect(page.getByTestId('credit-wikidata')).toContainText('CC0');
  await expect(page.getByTestId('credit-tmdb')).toHaveCount(0);
});

test('links to other sites open in a new tab with no opener and no referrer', async ({ page, baseURL }) => {
  await page.goto('/about');
  const external = page.locator('a[href^="http"]');
  await expect(external).toHaveCount(4);
  for (const link of await external.all()) {
    expect(await link.getAttribute('href')).not.toContain(new URL(baseURL!).host);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
});

const names = (page: Page) => page.getByTestId('film-card').getByRole('heading', { level: 3 });
async function cozyFive(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(names(page)).toHaveCount(5);
}

test('Undo while the next page loads keeps the cards, also when that page fails', async ({ page }) => {
  await cozyFive(page);
  const before = await names(page).allTextContents();
  await page.getByTestId('film-card').first().getByRole('button', { name: t.actions.notThis, exact: true }).click();
  await expect(page.getByTestId('inline-message')).toContainText(t.actions.outOfPicks(before[0]!));
  await expect(page.getByTestId('card-replacing')).toHaveCount(0);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/v1/recommend', async (route) => { await held; await route.abort(); });
  await page.getByTestId('more-picks').click();
  await page.getByTestId('inline-message').getByRole('button', { name: t.actions.undo, exact: true }).click();
  await expect(names(page)).toHaveText(before);
  release();
  await expect(page.getByTestId('picks-error')).toBeVisible();
  await expect(names(page)).toHaveText(before);
});

test('Try again after a failed page leaves out a card replaced since', async ({ page }) => {
  await cozyFive(page);
  await page.route('**/api/v1/recommend', (route) => route.abort());
  await page.getByTestId('more-picks').click();
  await expect(page.getByTestId('picks-error')).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByTestId('film-card').first().getByRole('button', { name: t.actions.notThis, exact: true }).click();
  await expect(page.getByTestId('inline-message')).toBeVisible();
  await expect(page.getByTestId('card-replacing')).toHaveCount(0);
  const replaced = (await names(page).first().getAttribute('id'))!.replace('film-', '');
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/v1/recommend'));
  await page.getByTestId('picks-error').getByRole('button', { name: t.tonight.retry }).click();
  expect((await sent).postDataJSON().exclude).toContain(replaced);
});
