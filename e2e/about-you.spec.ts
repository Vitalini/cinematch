import { expect, test, type Locator, type Page } from '@playwright/test';
import { startProfile } from './profile-helpers.ts';
import { openPacks, showAllFilms } from './taste.ts';
import { t } from '../src/i18n/index.ts';
import { aboutShort } from '../src/components/about-sentence.ts';
import { EMPTY_ABOUT, type AboutYou } from '../src/server/about-answers.ts';
import { expectInHistory } from './lists.ts';
import { settled, shiftInside } from './paint.ts';
import { inTheme } from './theme.ts';

const answers: AboutYou = {
  watchWith: ['partner'], lovedGenres: ['comedy', 'drama'], neverGenres: ['thriller'],
  eras: ['1990s_2000s'], intensity: 'gentle',
};
const chip = (page: Page, question: string, value: string) =>
  page.getByTestId(question).locator(`[data-testid="about-chip"][data-value="${value}"]`);
async function profile(page: Page) {
  const response = await page.request.get('/api/v1/profile');
  expect(response.ok()).toBe(true);
  return response.json();
}
async function fillAnswers(page: Page) {
  await page.getByTestId('about-more').click();
  await page.getByTestId('about-year-input').fill('1990');
  for (const [question, values] of [
    ['about-watch', answers.watchWith], ['about-loved', answers.lovedGenres],
    ['about-never', answers.neverGenres], ['about-eras', answers.eras],
  ] as const) for (const value of values) await chip(page, question, value).click();
  await page.getByTestId('about-intensity').getByRole('radio', { name: t.aboutYou.intensity.gentle, exact: true }).check();
}
async function addFilm(page: Page, query: string, title: string) {
  await page.getByTestId('about-film-search').fill(query);
  await page.getByRole('button', { name: t.aboutYou.films.addLabel(title), exact: true }).click();
}
async function save(page: Page) {
  await page.getByTestId('about-continue').click();
  await expect(page.getByTestId('about-step')).toHaveCount(0);
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
}
/** `above` is in full on the screen and ends over `below`. */
async function expectNoOverlap(above: Locator, below: Locator) {
  await expect(above).toBeInViewport({ ratio: 1 });
  const [a, b] = [(await above.boundingBox())!, (await below.boundingBox())!];
  expect(a.y + a.height).toBeLessThanOrEqual(b.y);
}
/** Opens the form from its row on You. */
async function edit(page: Page) {
  await page.goto('/you');
  await page.getByTestId('you-about').click();
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'edit');
}
/** Saves the form opened from You, which goes back there. */
async function saveEdit(page: Page) {
  await page.getByTestId('about-continue').click();
  await expect(page).toHaveURL(/\/you$/);
  await expect(page.getByTestId('you')).toHaveAttribute('data-state', 'ready');
}
async function seed(page: Page, about: AboutYou) {
  await page.goto('/onboarding');
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'first');
  await startProfile(page);
  expect((await page.request.patch('/api/v1/profile', { data: { about } })).ok()).toBe(true);
}

test('Skip discards all entered answers and films and never asks again', async ({ page }) => {
  await page.goto('/onboarding');
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'first');
  await fillAnswers(page);
  await addFilm(page, 'Paddington', 'Paddington 2');
  const writes: string[] = [];
  page.on('request', (r) => { if (['PATCH', 'POST'].includes(r.method())) writes.push(r.url()); });
  await page.getByTestId('about-skip').click();
  await expect(page.getByTestId('onboarding-film')).toHaveCount(6);
  await page.reload();
  await expect(page.getByTestId('onboarding-film')).toHaveCount(6);
  await expect(page.getByTestId('about-step')).toHaveCount(0);
  expect(await profile(page)).toMatchObject({ about: null, birthYear: null, marked: 0 });
  expect(writes).toEqual([]);
});

test('all seven answers save, You shows them and no answers enter localStorage', async ({ page }) => {
  await page.goto('/onboarding');
  await fillAnswers(page);
  await addFilm(page, 'Paddington', 'Paddington 2');
  await save(page);
  expect(await profile(page)).toMatchObject({ birthYear: 1990, about: answers, marked: 1 });
  await expect(page.getByTestId('about-summary')).toHaveCount(0);
  await page.goto('/you');
  await expect(page.getByTestId('you-about')).toContainText(aboutShort(1990, answers));
  const values = await page.evaluate(() => Object.values(localStorage));
  for (const value of values) for (const privateValue of ['comedy', 'drama', 'thriller', 'gentle', 'partner', '1990s', '1990']) {
    expect(value).not.toContain(privateValue);
  }
  await expectInHistory(page, { 'Paddington 2': t.rating.loved });
});

test('the form has its own page head; the Taste head comes back with the films and takes the focus, and Cancel in an edit goes back to You', async ({ page }) => {
  await page.goto('/onboarding');
  const step = page.getByTestId('about-step');
  const h1 = page.locator('h1');
  await expect(step).toHaveAttribute('data-mode', 'first');
  await expect(h1).toHaveCount(1);
  await expect(h1).toHaveText(t.aboutYou.title);
  await expect(step).toHaveAccessibleName(t.aboutYou.title);
  const eyebrow = step.getByText(t.aboutYou.eyebrow, { exact: true });
  await expect(eyebrow).toHaveClass(/visually-hidden-narrow/);
  expect((await eyebrow.boundingBox())!.height).toBe(1);
  const lead = step.getByText(t.aboutYou.lead, { exact: true });
  // One line: the box is one line height tall, give or take sub-pixel rounding.
  expect(Math.round(await lead.evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)))).toBe(1);
  await expect(step.getByText(t.aboutYou.lead, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: t.onboarding.title, exact: true })).toHaveCount(0);
  await expect(page.getByText(t.onboarding.lead, { exact: true })).toHaveCount(0);
  await page.getByTestId('about-skip').click();
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  await expect(h1).toHaveCount(1);
  await expect(h1).toHaveText(t.onboarding.title);
  await expect(h1).toBeFocused();
  await edit(page);
  await expect(h1).toHaveCount(1);
  await expect(h1).toHaveText(t.aboutYou.editTitle);
  await expect(h1).toBeFocused();
  await expect(page.getByRole('heading', { name: t.onboarding.title, exact: true })).toHaveCount(0);
  await expect(page.getByTestId('back-link')).toHaveText(t.nav.you);
  await page.getByTestId('about-skip').click();
  await expect(page).toHaveURL(/\/you$/);
  await expect(h1).toHaveText(t.nav.you);
});

test('the Taste tab leaves the edit form', async ({ page }) => {
  await seed(page, answers);
  await page.goto('/onboarding?about=edit');
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'edit');
  await page.getByRole('link', { name: t.nav.taste, exact: true }).click();
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  await expect(page.getByTestId('about-step')).toHaveCount(0);
});

test('a year error waits until the field is left, and Continue with a bad year keeps the form and the answers', async ({ page }) => {
  await page.goto('/onboarding');
  const input = page.getByTestId('about-year-input');
  const error = page.getByTestId('about-year-error');
  const writes: string[] = [];
  page.on('request', (r) => { if (['PATCH', 'POST'].includes(r.method())) writes.push(r.url()); });
  await chip(page, 'about-loved', 'comedy').click();
  await input.click();
  await input.pressSequentially('19');
  await expect(error).toHaveCount(0);
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  // Leaving the field shows the error beside it; the tap on the next question still lands.
  await chip(page, 'about-watch', 'partner').click();
  await expect(error).toHaveText(t.age.errors.digits);
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(chip(page, 'about-watch', 'partner')).toHaveAttribute('aria-pressed', 'true');
  // Typing again hides it until the field is left or the form is sent.
  await input.click();
  await input.pressSequentially('9');
  await expect(error).toHaveCount(0);
  await page.getByTestId('about-continue').click();
  await expect(error).toHaveText(t.age.errors.digits);
  await expect(input).toBeFocused();
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'first');
  await expect(input).toHaveValue('199');
  await expect(chip(page, 'about-loved', 'comedy')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page, 'about-watch', 'partner')).toHaveAttribute('aria-pressed', 'true');
  expect(writes).toEqual([]);
  await input.pressSequentially('0');
  await expect(error).toHaveCount(0);
  await save(page);
  expect(await profile(page)).toMatchObject({ birthYear: 1990, about: { ...EMPTY_ABOUT, lovedGenres: ['comedy'], watchWith: ['partner'] } });
});

test('Enter in the film search does not send the form', async ({ page }) => {
  await page.goto('/onboarding');
  const writes: string[] = [];
  page.on('request', (r) => { if (['PATCH', 'POST'].includes(r.method())) writes.push(r.url()); });
  await page.getByTestId('about-more').click();
  await page.getByTestId('about-film-search').fill('Paddington');
  await expect(page.getByRole('button', { name: t.aboutYou.films.addLabel('Paddington 2'), exact: true })).toBeVisible();
  await page.getByTestId('about-film-search').press('Enter');
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'first');
  await expect(page.getByTestId('about-continue')).toHaveText(t.aboutYou.continue);
  expect(writes).toEqual([]);
});

test('genres are disjoint in both directions and at most five can be loved', async ({ page }) => {
  await page.goto('/onboarding');
  await page.getByTestId('about-more').click();
  await chip(page, 'about-loved', 'comedy').click();
  await expect(chip(page, 'about-never', 'comedy')).toBeDisabled();
  await chip(page, 'about-never', 'thriller').click();
  await expect(chip(page, 'about-loved', 'thriller')).toBeDisabled();
  for (const genre of ['drama', 'action', 'romance', 'fantasy']) await chip(page, 'about-loved', genre).click();
  await expect(page.getByTestId('about-loved-count')).toHaveText(t.aboutYou.lovedCount(5, 5));
  await expect(chip(page, 'about-loved', 'animation')).toBeDisabled();
  await chip(page, 'about-loved', 'comedy').click();
  await expect(chip(page, 'about-never', 'comedy')).toBeEnabled();
  await expect(chip(page, 'about-loved', 'animation')).toBeEnabled();
  await chip(page, 'about-loved', 'animation').click();
  await save(page);
  expect((await profile(page)).about.lovedGenres).toEqual(['drama', 'action', 'romance', 'fantasy', 'animation']);
});

test('three favourite films become Loved it ratings and a fourth cannot be added', async ({ page }) => {
  await page.goto('/onboarding');
  await page.getByTestId('about-more').click();
  for (const title of ['Paddington 2', 'Arrival', 'Memento']) await addFilm(page, title, title);
  await expect(page.getByTestId('about-film')).toHaveCount(3);
  await page.getByTestId('about-film-search').fill('Taxi Driver');
  await expect(page.getByRole('button', { name: t.aboutYou.films.addLabel('Taxi Driver'), exact: true })).toBeDisabled();
  await save(page);
  expect(await profile(page)).toMatchObject({ marked: 3, about: null });
  await expectInHistory(page, { 'Paddington 2': t.rating.loved, Arrival: t.rating.loved, Memento: t.rating.loved });
});

test('a favourite film sent again after its answer was lost is the same change', async ({ page }) => {
  await page.goto('/onboarding');
  await startProfile(page);
  await page.getByTestId('about-more').click();
  await addFilm(page, 'Arrival', 'Arrival');
  const sent: string[] = [];
  await page.route('**/api/v1/reactions', async (route) => {
    sent.push(route.request().postDataJSON().tapId);
    if (sent.length > 1) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await page.getByTestId('about-continue').click();
  await expect(page.getByTestId('about-status')).toHaveText(t.aboutYou.filmsFailed);
  await save(page);
  expect(sent).toEqual([expect.any(String), sent[0]]);
  await expectInHistory(page, { Arrival: t.rating.loved });
});

test('edit pre-fills all answers, saves changes and orders the Taste themes', async ({ page }) => {
  await page.goto('/onboarding');
  await fillAnswers(page);
  await save(page);
  await edit(page);
  await expect(page.getByTestId('about-year-input')).toHaveValue('1990');
  for (const [question, values] of [
    ['about-watch', answers.watchWith], ['about-loved', answers.lovedGenres],
    ['about-never', answers.neverGenres], ['about-eras', answers.eras],
  ] as const) for (const value of values) await expect(chip(page, question, value)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('radio', { name: t.aboutYou.intensity.gentle, exact: true })).toBeChecked();
  await expect(page.getByTestId('about-film')).toHaveCount(0);
  await expect(page.getByTestId('about-continue')).toHaveText(t.aboutYou.save);
  await chip(page, 'about-never', 'thriller').click();
  await chip(page, 'about-never', 'crime').click();
  await saveEdit(page);
  const changed: AboutYou = { ...answers, neverGenres: ['crime'] };
  expect((await profile(page)).about).toEqual(changed);
  await page.getByRole('link', { name: t.nav.taste, exact: true }).click();
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  const themes = page.locator('.theme-chips button');
  await expect(themes.nth(0)).toHaveAttribute('data-testid', 'pack-default');
  await expect(themes.nth(1)).toHaveAttribute('data-theme', 'comedy');
  await expect(themes.nth(2)).toHaveAttribute('data-theme', 'drama');
  await openPacks(page);
  await page.getByTestId('all-packs').click();
  await expect(page.getByTestId('theme-chip').and(page.locator('[data-theme="crime"]'))).toHaveCount(0);
});

test('URL edit can cancel without saving or clear the year on Save', async ({ page }) => {
  await seed(page, answers);
  expect((await page.request.patch('/api/v1/profile', { data: { birthYear: 1990 } })).ok()).toBe(true);
  await page.goto('/onboarding?about=edit');
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'edit');
  await page.getByTestId('about-year-input').fill('');
  await chip(page, 'about-loved', 'comedy').click();
  await page.getByTestId('about-skip').click();
  await expect(page).toHaveURL(/\/you$/);
  expect(await profile(page)).toMatchObject({ birthYear: 1990, about: answers });
  await edit(page);
  await page.getByTestId('about-year-input').fill('');
  await saveEdit(page);
  expect(await profile(page)).toMatchObject({ birthYear: null, about: answers });
});

test('never genres leave the Taste films and packs and explicit naming lifts the pick filter', async ({ page }) => {
  await seed(page, { ...EMPTY_ABOUT, neverGenres: ['thriller'] });
  await page.reload();
  const response = await page.request.get('/api/v1/onboarding');
  expect(response.ok()).toBe(true);
  const data = await response.json() as { films: { id: string; genres: string[] }[] };
  expect(data.films.length).toBeGreaterThan(0);
  for (const film of data.films) expect(film.genres).not.toContain('thriller');
  await showAllFilms(page, data.films.length);
  expect(await page.getByTestId('onboarding-film').evaluateAll((els) => els.map((el) => el.getAttribute('data-film-id')))).toEqual(data.films.map((f) => f.id));
  const pack = await page.request.get('/api/v1/onboarding?pack=drama');
  expect(pack.ok()).toBe(true);
  for (const film of (await pack.json()).films) expect(film.genres).not.toContain('thriller');
  expect((await page.request.get('/api/v1/onboarding?pack=thriller')).status()).toBe(404);
  const picks = await page.request.post('/api/v1/recommend', { data: { moodId: 'cozy', company: 'solo', k: 5 } });
  expect(picks.ok()).toBe(true);
  const result = await picks.json();
  expect(result.items.length).toBeGreaterThan(0);
  expect(result.understood.without).toEqual(['thriller']);
  for (const item of result.items) expect(item.film.genres).not.toContain('thriller');
  const explicit = await page.request.post('/api/v1/recommend', { data: { text: 'a thriller', company: 'solo', k: 5 } });
  expect(explicit.ok()).toBe(true);
  const named = await explicit.json();
  expect(named.understood.without).toBeUndefined();
  expect(named.items.length).toBeGreaterThan(0);
});

test('Gentle is reported by the API and by the Tonight ceiling chip', async ({ page }) => {
  await seed(page, { ...EMPTY_ABOUT, intensity: 'gentle' });
  const response = await page.request.post('/api/v1/recommend', { data: { moodId: 'cozy', company: 'solo', k: 5 } });
  expect(response.ok()).toBe(true);
  expect((await response.json()).understood.ceiling).toBe('gentle');
  await page.goto('/');
  await page.getByRole('button', { name: t.moods.cozy.label, exact: false }).click();
  await expect(page.getByTestId('understood-ceiling')).toHaveText(t.understood.ceiling.gentle);
});

test('an existing profile sees the films rather than a forced form', async ({ page }) => {
  await page.goto('/you');
  await expect(page.getByTestId('you-about')).toContainText(t.you.aboutEmpty);
  await startProfile(page);
  expect((await page.request.patch('/api/v1/profile', { data: { birthYear: 1990 } })).ok()).toBe(true);
  await page.goto('/onboarding');
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  await expect(page.getByTestId('about-step')).toHaveCount(0);
});

for (const [width, height] of [[320, 740], [390, 844]] as const) {
  test(`the closed "More questions" row covers nothing at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/onboarding');
    const more = page.getByTestId('about-more');
    const loved = page.getByTestId('about-loved');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await settled(page);
    const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    // The row keeps its place in the page, under the last choice, wherever the page stands.
    for (const y of [0, end / 3, (2 * end) / 3, end]) {
      await page.evaluate((y) => window.scrollTo(0, y), y);
      const [row, choices] = [(await more.boundingBox())!, (await loved.boundingBox())!];
      expect(row.y).toBeGreaterThanOrEqual(choices.y + choices.height);
    }
    await expectNoOverlap(more, page.getByTestId('about-bar'));
    const heading = loved.locator('legend');
    for (const target of [heading, ...(await loved.getByTestId('about-chip').all())]) {
      await target.scrollIntoViewIfNeeded();
      const onTop = await target.evaluate((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        return hit != null && (el.contains(hit) || hit.contains(el));
      });
      expect(onTop, `${await target.textContent()} is not covered`).toBe(true);
    }
    expect(await shiftInside(page, 'main')).toBe(0);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} phone`, () => {
    inTheme(colorScheme);
    test.use({ viewport: { width: 390, height: 844 } });
    test('the form has no sideways scroll and the sticky bar stays visible', async ({ page }) => {
      await page.goto('/onboarding');
      await expect(page.getByTestId('about-step')).toBeVisible();
      for (const populated of [false, true]) {
        if (populated) {
          await fillAnswers(page);
          for (const genre of ['action', 'romance', 'fantasy']) await chip(page, 'about-loved', genre).click();
          await addFilm(page, 'Paddington', 'Paddington 2');
        }
        for (const end of ['top', 'bottom'] as const) {
          await page.evaluate((end) => window.scrollTo(0, end === 'top' ? 0 : document.documentElement.scrollHeight), end);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
          await expect(page.getByTestId('about-bar')).toBeInViewport({ ratio: 1 });
          await expect(page.getByTestId('about-continue')).toBeInViewport({ ratio: 1 });
          await expect(page.getByTestId('about-skip')).toBeInViewport({ ratio: 1 });
          if (!populated && end === 'bottom') await expectNoOverlap(page.getByTestId('about-more'), page.getByTestId('about-bar'));
        }
      }
    });
    test('the About you head is taller than the Taste head it replaces by its picture and one line of title at most', async ({ page }) => {
      // The form replaces the Taste head shown with the skeleton, so the Taste data is held until that head is measured.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/api/v1/onboarding', async (route) => {
        await held;
        await route.continue();
      });
      await page.goto('/onboarding');
      await page.evaluate(() => document.fonts.ready);
      const taste = (await page.locator('.hero').boundingBox())!;
      release();
      await expect(page.getByTestId('about-step')).toBeVisible();
      const hero = page.getByTestId('about-step').locator('.hero');
      const head = (await hero.boundingBox())!;
      // The picture with the gap under it: 96 px and 16 px.
      const picture = 112;
      const line = await hero.getByRole('heading', { level: 1 }).evaluate((h1) => parseFloat(getComputedStyle(h1).lineHeight));
      expect(head.height).toBeLessThanOrEqual(taste.height + picture + line);
      expect(head.width).toBeLessThanOrEqual(390);
    });
  });
}
test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
  test('the year and watch questions share a row', async ({ page }) => {
    await page.goto('/onboarding');
    await expect(page.getByTestId('about-step')).toBeVisible();
    const year = await page.getByTestId('about-year').boundingBox();
    const watch = await page.getByTestId('about-watch').boundingBox();
    expect(year!.y).toBe(watch!.y);
  });
});
