import { expect, test, type Locator, type Page } from '@playwright/test';
import { EMPTY_ABOUT, type AboutYou } from '../src/server/about-answers.ts';

const familyTitles = ['Paddington 2', 'My Neighbor Totoro', "Kiki's Delivery Service", 'Coco', 'The Straight Story'];
const cards = (page: Page) => page.getByTestId('film-card');
const understood = (page: Page) => page.getByRole('list', { name: 'Understood' });
const titles = (page: Page) => cards(page).getByRole('heading').allTextContents();

async function seed(page: Page, about: AboutYou) {
  await page.goto('/onboarding');
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'first');
  expect((await page.request.patch('/api/v1/profile', { data: { about } })).ok()).toBe(true);
}

async function profile(page: Page) {
  const response = await page.request.get('/api/v1/profile');
  expect(response.ok()).toBe(true);
  return response.json();
}

async function ask(page: Page, text: string) {
  if (await page.getByTestId('filters-toggle').getAttribute('aria-expanded') === 'false') await page.getByTestId('filters-toggle').click();
  await page.getByLabel('Or describe it').fill(text);
  await page.getByRole('button', { name: 'Find films', exact: true }).click();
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
  await page.getByTestId('filters-toggle').click();
  await expect(page.getByRole('radio', { name: 'With kids', exact: true })).toBeChecked();
  await expect(page.getByTestId('company-preset')).toHaveText('Set from your About you answers');
  await phone(page);
  await page.getByRole('radio', { name: 'Solo', exact: true }).check();
  await expect(page.getByTestId('company-preset')).toHaveCount(0);
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page)).toHaveCount(5);
  await expect(understood(page)).toContainText('Solo');
  await expect(understood(page)).not.toContainText('With kids');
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
  await expect(page.getByText('Only 4 films fit every limit you set.', { exact: true })).toBeVisible();
  await expect(page.getByTestId('more-picks')).toHaveCount(0);
  await phone(page);
});

test('a title request names the film and its year', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'like Arrival');
  await expect(understood(page)).toContainText('Like Arrival (2016)');
  await expect(cards(page).first()).toBeVisible();
  await phone(page);
});

test('a series request explains the limit and links to search without film picks', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'like Breaking Bad');
  await expect(page.getByTestId('series-notice')).toHaveText('“Breaking Bad” is a series. Picks cover films only.');
  const link = page.getByTestId('series-search');
  await expect(link).toHaveAttribute('href', '/search?q=Breaking%20Bad');
  await expect(cards(page)).toHaveCount(0);
  await phone(page, link);
});

test('a near title offers a correction instead of silently picking another film', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'like Arival');
  const correction = page.getByTestId('did-you-mean');
  await expect(correction).toHaveText('Did you mean Arrival (2016)?');
  await expect(cards(page)).toHaveCount(0);
  await phone(page, correction);
  await correction.click();
  await expect(page.getByLabel('Or describe it')).toHaveValue('like Arrival');
  await expect(understood(page)).toContainText('Like Arrival (2016)');
  await expect(cards(page).first()).toBeVisible();
});

test('unread text is quoted and offers search without picks', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'asdfgh');
  await expect(page.getByTestId('unclear')).toHaveText('I could not read “asdfgh”. Pick a mood or try a genre, a director or a film title.');
  await expect(cards(page)).toHaveCount(0);
  const link = page.getByTestId('unclear-search');
  await expect(link).toHaveAttribute('href', '/search?q=asdfgh');
  await phone(page, link);
});

test('era and negation words appear in Understood', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'a 1980s film, not scary');
  await expect(page.getByTestId('understood-era')).toHaveText('The 1980s');
  await expect(page.getByTestId('understood-applied')).toHaveText('Not scary');
  await expect(cards(page).first()).toBeVisible();
  await phone(page);
});

test('Five more has no repeated title and Back restores the first pick', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page)).toHaveCount(5);
  const first = await titles(page);
  const more = page.getByTestId('more-picks');
  await expect(more).toHaveText('Five more');
  await phone(page, more);
  await more.click();
  await expect(page.getByTestId('picks-page')).toHaveText('Picks 6–10 for this request');
  await expect(cards(page)).toHaveCount(5);
  const second = await titles(page);
  expect(new Set(second).size).toBe(5);
  for (const title of second) expect(first).not.toContain(title);
  await expect(page.getByRole('list', { name: 'Your five' })).toBeFocused();
  const back = page.getByTestId('picks-restart');
  await phone(page, more, back);
  await back.click();
  await expect(page.getByTestId('picks-page')).toHaveCount(0);
  await expect(cards(page).first().getByRole('heading')).toHaveText(first[0]!);
});

test('search labels close titles when the requested title is absent', async ({ page }) => {
  await page.goto('/search?q=Arival');
  await expect(page.getByTestId('search-closest')).toHaveText('No film called “Arival”. Closest titles:');
  await expect(cards(page).filter({ has: page.getByRole('heading', { name: 'Arrival', exact: true }) })).toBeVisible();
  await expect(page.getByText(/\d+ results? for “Arival”/)).toHaveCount(0);
  await phone(page);
});

test('adding a favourite announces its title and Undo leaves the form open', async ({ page }) => {
  await page.goto('/onboarding');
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

test('an impossible family runtime explains why there are no picks', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'with kids under 60 minutes');
  await expect(page.getByTestId('empty')).toHaveText('No film fits all of that. Try a longer runtime, another company or fewer words.');
  await expect(cards(page)).toHaveCount(0);
  await expect(page.getByTestId('more-picks')).toHaveCount(0);
  await phone(page);
});

test('a comparative without a film explains the dropped phrase', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'a slow film but newer');
  await expect(page.getByTestId('understood-applied')).toHaveText('Slow pace');
  await expect(page.getByTestId('understood-dropped')).toHaveText('“newer” needs a film to compare with, such as “like Arrival but newer”');
  await expect(cards(page).first()).toBeVisible();
  await phone(page);
});

test('Similar labels close suggestions and lets the person choose the film', async ({ page }) => {
  await page.goto('/similar');
  await page.getByRole('combobox', { name: 'A film you liked' }).fill('Arival');
  await expect(page.getByTestId('similar-closest')).toHaveText('No film called “Arival”. Closest titles:');
  const arrival = page.getByRole('option', { name: /Arrival/ });
  await phone(page, arrival);
  await arrival.click();
  await expect(understood(page)).toContainText('Like Arrival (2016)');
  await expect(cards(page)).toHaveCount(5);
});

test('About you and Taste label close film search results', async ({ page }) => {
  await page.goto('/onboarding');
  await page.getByTestId('about-film-search').fill('Arival');
  await expect(page.getByTestId('film-search-closest')).toHaveText('No film called “Arival”. Closest titles:');
  await expect(page.getByRole('button', { name: 'Add Arrival as loved', exact: true })).toBeVisible();
  await phone(page);
  await page.getByTestId('about-skip').click();
  await expect(page.getByTestId('onboarding-film')).toHaveCount(30);
  await page.getByRole('searchbox', { name: 'Add a film you know', exact: true }).fill('Arival');
  await expect(page.getByTestId('film-search-closest')).toHaveText('No film called “Arival”. Closest titles:');
  await phone(page);
});
