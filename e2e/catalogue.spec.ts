import { expect, test, type Page } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { EMPTY_ABOUT } from '../src/server/about-answers.ts';

const cards = (page: Page) => page.getByTestId('film-card');
const familyTitles = ['Paddington 2', 'My Neighbor Totoro', "Kiki's Delivery Service"];

// The fixture has no Toy Story. Use its named family sequel for the first-result check.
test('search puts Paddington 2 (2017) first', async ({ page }) => {
  await page.goto('/search?q=paddington%202');
  const first = cards(page).first();
  await expect(first.getByRole('heading')).toHaveText('Paddington 2');
  await expect(first.locator('.card-meta')).toContainText('2017');
});

// Neither Frozen film nor a homonym pair is in the fixture. Check the visible year instead.
test('search shows My Neighbor Totoro with its year', async ({ page }) => {
  await page.goto('/search?q=my%20neighbor%20totoro');
  const first = cards(page).first();
  await expect(first.getByRole('heading')).toHaveText('My Neighbor Totoro');
  await expect(first.locator('.card-meta')).toContainText('1988');
});

// The fixture has no Wages of Fear. Check a normalised title spelling.
test('search finds Kiki’s Delivery Service with a curly apostrophe', async ({ page }) => {
  await page.goto(`/search?q=${encodeURIComponent('Kiki’s Delivery Service')}`);
  await expect(cards(page).first().getByRole('heading')).toHaveText("Kiki's Delivery Service");
  await expect(page.getByTestId('search-closest')).toHaveCount(0);
});

// Scary has no tagged fixture picks. Funny exercises the same labelled close-mood fill.
test('With kids and Funny labels the fill and keeps every card in the family pool', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: 'With kids', exact: true }).check();
  await page.getByRole('button', { name: /^Make me laugh/ }).click();
  await expect(page.getByTestId('kids-fill')).toHaveText('Only 1 film fits this mood with kids. Close ones follow.');
  await expect(cards(page).first().getByRole('heading')).toHaveText('Paddington 2');
  const totoro = cards(page).filter({ has: page.getByRole('heading', { name: 'My Neighbor Totoro', exact: true }) });
  await totoro.getByTestId('card-more').click();
  await expect(totoro.locator('.card-reasons')).toContainText(t.reasons.closeMood('Cozy'));
  await expect(totoro.locator('.card-meta')).toHaveText(/ · Animation$/);
  for (const title of await cards(page).getByRole('heading').allTextContents()) {
    expect(familyTitles).toContain(title);
  }
});

/** The card titles Tonight shows for a text typed alone on a fresh page. */
async function typedAlone(page: Page, text: string): Promise<string[]> {
  await page.goto('/');
  const filters = page.getByTestId('filters-toggle');
  if ((await filters.getAttribute('aria-expanded')) === 'false') await filters.click();
  await page.getByLabel('Or describe it').fill(text);
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/v1/recommend') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Find films', exact: true }).click();
  await answered;
  await expect(cards(page)).toHaveCount(5);
  return cards(page).getByRole('heading').allTextContents();
}

// City of God is the fixture film with an original title (Cidade de Deus).
test('an original title typed alone on Tonight reads as the film, as its English title does', async ({ page }) => {
  const english = await typedAlone(page, 'City of God');
  const original = await typedAlone(page, 'Cidade de Deus');
  expect(original[0]).toBe('City of God');
  expect(original).toEqual(english);
  await expect(page.getByTestId('understood-semantic')).toBeVisible();
});

test('a 2010-on About-you profile gets at least three recent Cozy picks', async ({ page }) => {
  await page.goto('/onboarding');
  await expect(page.getByTestId('about-step')).toBeVisible();
  const saved = await page.request.patch('/api/v1/profile', { data: { about: { ...EMPTY_ABOUT, eras: ['2010s_now'] } } });
  expect(saved.ok()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page)).toHaveCount(5);
  const metadata = await cards(page).locator('.card-meta').allTextContents();
  const years = metadata.map((text) => Number(text.match(/^\d{4}/)?.[0]));
  expect(years.filter((year) => year >= 2010).length).toBeGreaterThanOrEqual(3);
});
