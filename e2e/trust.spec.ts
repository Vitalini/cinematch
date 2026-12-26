import { expect, test, type Locator, type Page, type Request, type Response } from '@playwright/test';
import { t } from '../src/i18n/index.ts';
import { EMPTY_ABOUT, type AboutYou } from '../src/server/about-answers.ts';
import { faint } from './contrast.ts';
import { searchRow } from './lists.ts';
import { pickCards as cards, pickTitles, titlesOf as titles } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openSearch } from './taste.ts';

const RECOMMEND = (r: Request) => r.url().endsWith('/api/v1/recommend');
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
  await expect(page.getByTestId('short-set')).toHaveText('Only 4 films here meet all your limits.');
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

test('a limit changed on page two starts at the first page of the new list', async ({ page }) => {
  await page.goto('/');
  const cozy = page.getByRole('button', { name: /^Cozy/ });
  const less = page.getByRole('radio', { name: t.familiarity.less, exact: true });
  const pageLine = page.getByTestId('picks-page');
  await cozy.click();
  await expect(cards(page)).toHaveCount(5);
  await page.getByTestId('more-picks').click();
  await expect(pageLine).toHaveText('Picks 6–10 for this request');

  await page.getByTestId('request-change').click();
  await page.getByTestId('filters-toggle').click();
  const changed = page.waitForResponse('**/api/v1/recommend');
  await less.check();
  const { items } = (await (await changed).json()) as { items: Array<{ film: { id: string; title: string } }> };
  const first = items.map((i) => i.film.title);
  await expect(pageLine).toHaveCount(0);
  // The chooser is still open over the new list: the mood closes it, and is no wish for the next five.
  const asked = page.waitForRequest(RECOMMEND);
  await cozy.click();
  const body = (await asked).postDataJSON() as { exclude?: string[] };
  expect(body).toMatchObject({ moodId: 'cozy', familiarity: 'less' });
  expect(items.filter((i) => body.exclude?.includes(i.film.id)).map((i) => i.film.title), 'films of the new list that nobody saw').toEqual([]);
  await expect(page.getByTestId('folded-request')).toBeVisible();
  await expect(cards(page)).toHaveCount(5);
  await expect(page.getByRole('list', { name: 'Five for tonight' })).toBeVisible();
  await expect(pageLine).toHaveCount(0);
  expect(await titles(page)).toEqual(first);

  // The mood asked again with nothing changed still gives the next five.
  await page.getByTestId('request-change').click();
  await cozy.click();
  await expect(pageLine).toHaveText('Picks 6–10 for this request');
  for (const title of await titles(page)) expect(first).not.toContain(title);

  // A removal and a length on page two start again too.
  await page.getByTestId('understood-lesser-known').getByRole('button').click();
  await expect(page.getByTestId('understood-lesser-known')).toHaveCount(0);
  await expect(pageLine).toHaveCount(0);
});

test('a list that loaded behind the open chooser goes on after its pages once they are asked for', async ({ page }) => {
  await page.goto('/');
  const cozy = page.getByRole('button', { name: /^Cozy/ });
  const pageLine = page.getByTestId('picks-page');
  await cozy.click();
  await expect(cards(page)).toHaveCount(5);
  await page.getByTestId('request-change').click();
  await page.getByTestId('filters-toggle').click();
  const changed = page.waitForResponse('**/api/v1/recommend');
  await page.getByRole('radio', { name: t.familiarity.less, exact: true }).check();
  await changed;
  await expect(cards(page)).toHaveCount(5);
  const seen = await titles(page);
  await page.getByTestId('more-picks').click();
  await expect(pageLine).toHaveText('Picks 6–10 for this request');
  seen.push(...(await titles(page)));

  await cozy.click();
  await expect(pageLine).toHaveText('Picks 11–15 for this request');
  for (const title of await titles(page)) expect(seen).not.toContain(title);
});

test('a company the person chose starts at the first page, also when the picks were for it before', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await page.getByTestId('more-picks').click();
  const pageLine = page.getByTestId('picks-page');
  await expect(pageLine).toHaveText('Picks 6–10 for this request');
  await page.getByTestId('request-change').click();
  await page.getByTestId('filters-toggle').click();
  const asked = page.waitForRequest(RECOMMEND);
  await page.getByRole('radio', { name: 'Solo', exact: true }).click();
  const body = (await asked).postDataJSON() as { company?: string; exclude?: string[] };
  expect(body.company).toBe('solo');
  expect(body.exclude ?? []).toEqual([]);
  await expect(pageLine).toHaveCount(0);
});

test('a tap on a limit that already holds asks for nothing, and the mood then gives the next five', async ({ page }) => {
  await seed(page, { ...EMPTY_ABOUT, watchWith: ['kids'] });
  await page.goto('/');
  const cozy = page.getByRole('button', { name: /^Cozy/ });
  const pageLine = page.getByTestId('picks-page');
  await cozy.click();
  await page.getByTestId('understood-company').getByRole('button').click();
  await expect(page.getByTestId('folded-request')).toContainText('Solo');
  await expect(cards(page)).toHaveCount(5);
  const first = await titles(page);

  await page.getByTestId('request-change').click();
  await page.getByTestId('filters-toggle').click();
  const solo = page.getByRole('radio', { name: 'Solo', exact: true });
  await expect(solo).toBeChecked();
  const asked: Request[] = [];
  page.on('request', (r) => void (RECOMMEND(r) && asked.push(r)));
  await solo.click();
  await page.getByTestId('limits-done').click();
  const next = page.waitForRequest(RECOMMEND);
  await cozy.click();
  const { exclude = [] } = (await next).postDataJSON() as { exclude?: string[] };
  await expect(pageLine).toHaveText('Picks 6–10 for this request');
  expect(asked).toHaveLength(1);
  expect(exclude).toHaveLength(5);
  for (const title of await titles(page)) expect(first).not.toContain(title);
});

test('films that loaded behind the open chooser are not left out of another mood', async ({ page }) => {
  type Answer = { items: Array<{ film: { id: string } }> };
  const idsOf = async (answer: Promise<Response>) => ((await (await answer).json()) as Answer).items.map((i) => i.film.id);
  const answered = () => page.waitForResponse((r) => RECOMMEND(r.request()));
  await page.goto('/');
  const seen = answered();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  const shown = await idsOf(seen);
  await expect(cards(page)).toHaveCount(5);
  await page.getByTestId('request-change').click();
  await page.getByTestId('filters-toggle').click();
  const changed = answered();
  await page.getByRole('radio', { name: t.familiarity.less, exact: true }).check();
  const hidden = (await idsOf(changed)).filter((id) => !shown.includes(id));
  expect(hidden.length).toBeGreaterThan(0);
  await expect(page.locator('.results[data-request]')).toHaveAttribute('aria-busy', 'false');
  await page.getByTestId('limits-done').click();
  const asked = page.waitForRequest(RECOMMEND);
  await page.getByRole('button', { name: /^Feel good/ }).click();
  const { exclude = [] } = (await asked).postDataJSON() as { exclude?: string[] };
  expect([...exclude].sort()).toEqual([...shown].sort());
});

test('two countries left out are two chips, and one can come back alone', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'a film not from the United States or the United Kingdom');
  const chips = page.getByTestId('understood-origin');
  await expect(chips).toHaveText(['Not from United Kingdom', 'Not from United States']);
  await phone(page, ...(await chips.getByRole('button').all()));
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const lines = await chips.evaluateAll((all) =>
      all.map((chip) => {
        const range = document.createRange();
        range.selectNodeContents(chip.querySelector('button')!.firstChild!);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      }),
    );
    expect(lines).toEqual([1, 1]);
  }
  const sent = page.waitForRequest(RECOMMEND);
  await chips.getByRole('button', { name: t.understood.remove('Not from United States'), exact: true }).click();
  expect((await sent).postDataJSON()).toMatchObject({ drop: ['country_out:US'] });
  await expect(chips).toHaveText(['Not from United Kingdom']);
});

test('a request of one letter says what it needs, and asks for no picks', async ({ page }) => {
  let asked = 0;
  page.on('request', (r) => void (RECOMMEND(r) && asked++));
  await page.goto('/');
  const field = page.getByLabel(t.tonight.textLabel);
  const short = page.getByTestId('text-short');
  for (const text of ['m', '  m ', 'e\u0301']) {
    await ask(page, text);
    await expect(short).toHaveText(t.tonight.textShort);
    await expect(field).toBeFocused();
    await phone(page);
    await field.fill('');
    await expect(short).toHaveCount(0);
  }
  await expect(page.getByTestId('folded-request')).toHaveCount(0);
  expect(asked).toBe(0);
  await ask(page, 'up');
  await expect(page.getByTestId('folded-request')).toBeVisible();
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
  expect((await sent).postDataJSON()).toMatchObject({ text: 'like Arrival but newer, under two hours', drop: ['minutes:119'] });
  await expect(marks).toHaveText(['Close to Arrival', 'Released 2017 or later']);
  await expect(page.getByTestId('folded-name')).toHaveText('“like Arrival but newer, under two hours”');
  await expect(page.getByTestId('folded-request')).toContainText('Solo · Any length');
  await expect(page.getByRole('heading', { name: t.tonight.resultsTitle(5) })).toBeFocused();

  // A length chosen now holds; the one the text named stays taken back.
  await page.getByTestId('request-change').click();
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: 'Up to 150 min' }).check();
  await expect(marks).toHaveText(['Close to Arrival', 'Released 2017 or later', 'Up to 150 min']);

  // The same sentence sent again has all its parts, beside the length of the form.
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(marks).toHaveText(['Close to Arrival', 'Released 2017 or later', 'Up to 150 min', 'Up to 119 min']);
});

test('words the catalog knows nothing about are named over the open film', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'a silent drama');
  await expect(page.getByTestId('understood-unknown')).toHaveText('Not used: “silent” as a limit. CineMatch does not know this about its films.');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    expect(await faint(page), colorScheme).toEqual([]);
  }
  expect((await page.getByTestId('understood-unknown').boundingBox())!.y).toBeLessThan((await cards(page).locator('h3').first().boundingBox())!.y);
  await phone(page);
});

test('a request no film fits names each limit, and a tap takes one away', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'with kids under 60 minutes');
  const empty = page.getByTestId('empty');
  await expect(empty.getByRole('heading')).toHaveText('No film fits both');
  const rows = empty.getByRole('button');
  await expect(rows).toHaveText(['Any length', 'Without kids']);
  await expect(cards(page)).toHaveCount(0);
  await expect(page.getByTestId('more-picks')).toHaveCount(0);
  await phone(page, ...(await rows.all()));
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/v1/recommend'));
  await rows.first().click();
  expect((await sent).postDataJSON()).toMatchObject({ text: 'with kids under 60 minutes', drop: ['minutes:59'] });
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId('understood-company')).toHaveText('With kids');
});

test('one of two genres comes back, and the other stays out', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'a drama, not a western, no musicals');
  const out = page.getByTestId('understood-left-out');
  await expect(out).toHaveCount(2);
  const sent = page.waitForRequest(RECOMMEND);
  await out.filter({ hasText: /western/i }).getByRole('button').click();
  expect((await sent).postDataJSON()).toMatchObject({ drop: ['genre_out:western'] });
  await expect(out).toHaveCount(1);
  await expect(out).toHaveAttribute('data-value', 'music');
});

test('With kids of the form and of the text leave one by one', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: t.company.kids, exact: true }).check();
  await ask(page, 'A comedy for the kids.');
  const kids = page.getByTestId('understood-company');
  await expect(kids).toHaveText([t.company.kids, t.company.kids]);
  const sent = page.waitForRequest(RECOMMEND);
  await kids.first().getByRole('button').click();
  expect((await sent).postDataJSON()).toMatchObject({ company: 'kids', drop: ['company'] });
  await expect(kids).toHaveText([t.company.kids]);
  await expect(page.getByTestId('folded-request')).toContainText(t.company.kids);
});

test('the closed request says the length that “shorter” comes to', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'Like Arrival but shorter.');
  await expect(page.getByTestId('folded-request')).toContainText(/Solo · up to \d+ min/);
});

test('a limit of the form leaves in the form itself', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: t.runtime.upTo(90), exact: true }).check();
  await page.getByRole('button', { name: /^Cozy/ }).click();
  const chip = page.getByTestId('understood-runtime').getByRole('button');
  await expect(chip).toHaveText(t.runtime.upTo(90));
  await phone(page, chip);
  const sent = page.waitForRequest(RECOMMEND);
  await chip.click();
  const body = (await sent).postDataJSON();
  expect(body).not.toHaveProperty('maxRuntimeMin');
  expect(body).not.toHaveProperty('drop');
  await expect(chip).toHaveCount(0);
  await page.getByTestId('request-change').click();
  await expect(page.getByTestId('limits-line')).toHaveText('Solo · Any length');
  await page.getByTestId('filters-toggle').click();
  await expect(page.getByRole('radio', { name: t.runtime.any, exact: true })).toBeChecked();
});

test('less widely known is a limit of the form, and leaves with one tap', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('filters-toggle').click();
  await expect(page.getByRole('radio', { name: t.familiarity.any, exact: true })).toBeChecked();
  await page.getByRole('radio', { name: t.familiarity.less, exact: true }).check();
  await expect(page.getByTestId('limits-line')).toHaveText('Solo · Any length · less widely known');
  await phone(page);
  const asked = page.waitForRequest(RECOMMEND);
  await page.getByRole('button', { name: /^Cozy/ }).click();
  expect((await asked).postDataJSON()).toMatchObject({ familiarity: 'less' });
  const chip = page.getByTestId('understood-lesser-known').getByRole('button');
  await expect(chip).toHaveText(t.understood.lesserKnown);
  const sent = page.waitForRequest(RECOMMEND);
  await chip.click();
  expect((await sent).postDataJSON()).not.toHaveProperty('familiarity');
  await expect(chip).toHaveCount(0);
});

test('a person with twenty ratings can ask for less widely known films', async ({ page }) => {
  await page.goto('/onboarding');
  await startProfile(page);
  const { films } = await (await page.request.get('/api/v1/onboarding')).json() as { films: Array<{ id: string }> };
  const rate = async (from: number, to: number) =>
    expect((await page.request.post('/api/v1/onboarding', { data: { marks: films.slice(from, to).map(({ id }) => ({ filmId: id, kind: 'seen' })) } })).ok()).toBe(true);
  const offer = page.getByTestId('less-known-offer');
  await rate(0, 19);
  await page.goto('/');
  await page.getByRole('button', { name: /^Cozy/ }).click();
  await expect(cards(page).first()).toBeVisible();
  await expect(offer).toHaveCount(0);
  await rate(19, 20);
  await page.goto('/');
  const before = page.waitForRequest(RECOMMEND);
  await page.getByRole('button', { name: /^Cozy/ }).click();
  expect((await before).postDataJSON()).not.toHaveProperty('familiarity');
  await expect(offer).toHaveText('Know these already? Show less widely known films.');
  await phone(page);
  const sent = page.waitForRequest(RECOMMEND);
  await offer.getByRole('button').click();
  expect((await sent).postDataJSON()).toMatchObject({ moodId: 'cozy', familiarity: 'less' });
  await expect(page.getByTestId('understood-lesser-known')).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test('a comparative without a film explains the dropped phrase', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'a slow film but newer');
  await expect(page.getByTestId('understood-applied')).toHaveText('Slow pace');
  await expect(page.getByTestId('understood-dropped')).toHaveText('Not used: “newer”. It needs a film to compare with: type “like”, the title, then “but newer”.');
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
