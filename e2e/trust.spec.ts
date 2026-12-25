import { expect, test, type Locator, type Page } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { EMPTY_ABOUT, type AboutYou } from '../src/server/about-answers.ts';
import { searchRow } from './lists.ts';
import { pickCards as cards, pickTitles, titlesOf as titles } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openSearch } from './taste.ts';

const familyTitles = ['Paddington 2', 'My Neighbor Totoro', "Kiki's Delivery Service"];
const understood = (page: Page) => page.getByRole('list', { name: t.tonight.understood });

async function seed(page: Page, about: AboutYou) {
  await page.goto('/onboarding');
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'first');
  await startProfile(page);
  expect((await page.request.patch('/api/v1/profile', { data: { about } })).ok()).toBe(true);
}

async function profile(page: Page) {
  const response = await page.request.get('/api/v1/profile');
  expect(response.ok()).toBe(true);
  return response.json();
}

async function ask(page: Page, text: string) {
  await page.getByLabel('Or in your own words').fill(text);
  await page.getByRole('button', { name: 'Find', exact: true }).click();
}

async function phone(page: Page, ...controls: Locator[]) {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const control of controls) {
    await expect(control).toBeVisible();
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
}

test.use({ viewport: { width: 390, height: 844 } });

test('With kids returns only family films', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: 'With kids', exact: true }).check();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page).first()).toBeVisible();
  for (const title of await titles(page)) expect(familyTitles).toContain(title);
  await phone(page);
});

test('the Kids preset can change for tonight without changing the saved answer', async ({ page }) => {
  await seed(page, { ...EMPTY_ABOUT, watchWith: ['kids'] });
  await page.goto('/');
  await expect(page.getByTestId('limits-line')).toHaveText('With kids · Any length');
  await page.getByTestId('filters-toggle').click();
  await expect(page.getByRole('radio', { name: 'With kids', exact: true })).toBeChecked();
  await expect(page.getByTestId('company-preset')).toHaveText('Set from your About you answers');
  await phone(page);
  await page.getByRole('radio', { name: 'Solo', exact: true }).check();
  await expect(page.getByTestId('company-preset')).toHaveCount(0);
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page)).toHaveCount(5);
  await expect(page.getByTestId('folded-request')).toContainText('Solo · Any length');
  await page.reload();
  await page.getByTestId('filters-toggle').click();
  await expect(page.getByRole('radio', { name: 'With kids', exact: true })).toBeChecked();
  expect(await profile(page)).toMatchObject({ about: { watchWith: ['kids'] } });
});

test('a director request returns only that director’s four fixture films', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'Villeneuve');
  await expect(page.getByTestId('understood-person')).toHaveText('Director: Denis Villeneuve');
  await expect(cards(page)).toHaveCount(4);
  expect((await titles(page)).sort()).toEqual(['Arrival', 'Dune', 'Prisoners', 'Sicario']);
  await expect(page.getByTestId('short-set')).toHaveText('Four films fit. Change limits to see more.');
  await expect(page.getByTestId('more-picks')).toHaveCount(0);
  await phone(page);
});

test('a title request names the film', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'like Arrival');
  await expect(understood(page)).toContainText('Close to Arrival');
  await expect(cards(page).first()).toBeVisible();
  await phone(page);
});

test('a series request explains the limit and links to search without film picks', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'like Breaking Bad');
  await expect(page.getByTestId('series-notice')).toHaveText('Breaking Bad is a series. Picks cover films only.');
  const link = page.getByTestId('series-search');
  await expect(link).toHaveAttribute('href', '/search?q=Breaking%20Bad');
  await expect(cards(page)).toHaveCount(0);
  await phone(page, link);
});

test('a near title offers a correction instead of silently picking another film', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'like Arival');
  const correction = page.getByTestId('did-you-mean');
  await expect(correction).toHaveText('Did you mean Arrival?');
  await expect(cards(page)).toHaveCount(0);
  await phone(page, correction);
  await correction.click();
  await expect(page.getByTestId('folded-name')).toHaveText('“like Arrival”');
  await expect(page.locator('.text-input')).toHaveValue('like Arrival');
  await expect(understood(page)).toContainText('Close to Arrival');
  await expect(cards(page).first()).toBeVisible();
});

test('unread text offers a mood or a search, without picks', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'asdfgh');
  await expect(page.getByTestId('unclear')).toHaveText('CineMatch did not understand this. Try a mood, or search for a title.');
  await expect(cards(page)).toHaveCount(0);
  const link = page.getByTestId('unclear-search');
  await expect(link).toHaveAttribute('href', '/search?q=asdfgh');
  await phone(page, link);
});

test('era and negation words appear as chips', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'a 1980s film, not scary');
  await expect(page.getByTestId('understood-era')).toHaveText('The 1980s');
  await expect(page.getByTestId('understood-applied')).toHaveText('Not scary');
  await expect(cards(page).first()).toBeVisible();
  await phone(page);
});

test('Show five more has no repeated title and Back restores the first pick', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page)).toHaveCount(5);
  const first = await titles(page);
  const more = page.getByTestId('more-picks');
  await expect(more).toHaveText('Show five more');
  await phone(page, more);
  await more.click();
  await expect(page.getByTestId('picks-page')).toHaveText('Picks 6–10 for this request');
  await expect(cards(page)).toHaveCount(5);
  const second = await titles(page);
  expect(new Set(second).size).toBe(5);
  for (const title of second) expect(first).not.toContain(title);
  await expect(page.getByRole('list', { name: 'Five for tonight' })).toBeFocused();
  const back = page.getByTestId('picks-restart');
  await phone(page, more, back);
  await back.click();
  await expect(page.getByTestId('picks-page')).toHaveCount(0);
  await expect(pickTitles(page).first()).toHaveText(first[0]!);
});

test('search labels close titles when the requested title is absent', async ({ page }) => {
  await page.goto('/search?q=Arival');
  await expect(page.getByTestId('search-closest')).toHaveText(t.search.closest);
  await expect(searchRow(page, 'Arrival')).toBeVisible();
  await expect(page.getByText(/\d+ results? for “Arival”/)).toHaveCount(0);
  await phone(page);
});

test('adding a favourite announces its title and Undo leaves the form open', async ({ page }) => {
  await page.goto('/onboarding');
  await page.getByTestId('about-more').click();
  await page.getByTestId('about-film-search').fill('Amélie');
  await page.getByTestId('about-film-add').first().click();
  const added = page.getByTestId('film-search-added');
  await expect(added).toHaveText('Added Amélie (2001).');
  await expect(page.getByRole('status').filter({ has: added })).toContainText('Added Amélie (2001).');
  await expect(page.getByTestId('about-film')).toContainText('Amélie');
  const undo = page.getByTestId('film-search-undo');
  await expect(undo).toHaveAccessibleName('Undo adding Amélie');
  await phone(page, undo);
  await undo.click();
  await expect(added).toHaveCount(0);
  await expect(page.getByTestId('about-film')).toHaveCount(0);
  await expect(page.getByTestId('about-step')).toBeVisible();
  await expect(page.getByTestId('about-film-search')).toBeFocused();
});

test('each part of a sentence is a chip, and a tap takes back that part only', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'like Arrival but newer, under two hours');
  const marks = understood(page).getByRole('button', { name: /^Remove/ });
  await expect(marks).toHaveText(['Close to Arrival', 'Released 2017 or later', 'Up to 119 min']);
  await expect(page.getByTestId('understood-company')).toHaveText('Solo');
  await expect(page.getByTestId('folded-request')).toContainText('Solo · up to 119 min');
  await phone(page, ...(await marks.all()));

  const sent = page.waitForRequest((r) => r.url().endsWith('/api/v1/recommend'));
  await marks.filter({ hasText: 'Up to 119 min' }).click();
  expect((await sent).postDataJSON()).toMatchObject({ text: 'like Arrival but newer, under two hours', drop: ['runtime'] });
  await expect(marks).toHaveText(['Close to Arrival', 'Released 2017 or later']);
  await expect(page.getByTestId('folded-name')).toHaveText('“like Arrival but newer, under two hours”');
  await expect(page.getByTestId('folded-request')).toContainText('Solo · Any length');
  await expect(page.getByRole('heading', { name: t.tonight.resultsTitle(5) })).toBeFocused();

  // A length chosen now holds; the one the text named stays taken back.
  await page.getByTestId('request-change').click();
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: 'Up to 150 min' }).check();
  await expect(marks).toHaveText(['Close to Arrival', 'Released 2017 or later', 'Up to 150 min']);

  // The same sentence sent again has all its parts.
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(marks).toHaveCount(3);
});

test('words the catalog knows nothing about are named', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'a silent western from 2024');
  await expect(page.getByTestId('understood-unknown')).toHaveText('Not used: “silent” as a limit. CineMatch does not know this about its films.');
  await phone(page);
});

test('a request no film fits names each limit, and a tap takes one away', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'with kids under 60 minutes');
  const empty = page.getByTestId('empty');
  await expect(empty.getByRole('heading')).toHaveText('No film fits both');
  const rows = empty.getByRole('button');
  await expect(rows).toHaveText([/^Any length\d+ films?$/, /^Without kids(No films|\d+ films?)$/]);
  await expect(cards(page)).toHaveCount(0);
  await expect(page.getByTestId('more-picks')).toHaveCount(0);
  await phone(page, ...(await rows.all()));
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/v1/recommend'));
  await rows.first().click();
  expect((await sent).postDataJSON()).toMatchObject({ text: 'with kids under 60 minutes', drop: ['runtime'] });
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId('understood-company')).toHaveText('With kids');
});

test('a comparative without a film explains the dropped phrase', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'a slow film but newer');
  await expect(page.getByTestId('understood-applied')).toHaveText('Slow pace');
  await expect(page.getByTestId('understood-dropped')).toHaveText('Not used: “newer”. It needs a film to compare with, such as “like Arrival but newer”.');
  await expect(cards(page).first()).toBeVisible();
  await phone(page);
});

test('About you and Taste label close film search results', async ({ page }) => {
  await page.goto('/onboarding');
  await page.getByTestId('about-more').click();
  await page.getByTestId('about-film-search').fill('Arival');
  await expect(page.getByTestId('film-search-closest')).toHaveText('No film called “Arival”. Closest titles:');
  await expect(page.getByRole('button', { name: 'Add Arrival as loved', exact: true })).toBeVisible();
  await phone(page);
  await page.getByTestId('about-skip').click();
  await expect(page.getByTestId('onboarding-film')).toHaveCount(6);
  await openSearch(page);
  await page.getByRole('searchbox', { name: 'Add a film you know', exact: true }).fill('Arival');
  await expect(page.getByTestId('film-search-closest')).toHaveText('No film called “Arival”. Closest titles:');
  await phone(page);
});
