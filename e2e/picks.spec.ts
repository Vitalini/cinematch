import { t } from '../src/i18n/index.ts';
import { expect, test } from '@playwright/test';

test('a first visit goes through onboarding, then a mood gives five cards with reasons', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('first-run')).toBeVisible();
  await page.getByRole('link', { name: 'Teach it your taste' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByTestId('about-step').getByTestId('about-skip').click();

  const rows = page.getByTestId('onboarding-film');
  await expect(rows).toHaveCount(30);
  const loved: string[] = [];
  for (let i = 0; i < 10; i++) {
    const verdict = i < 5 ? t.rating.loved : i < 8 ? t.rating.not_for_me : t.rating.ok;
    if (i < 5) loved.push((await rows.nth(i).getByRole('heading').textContent())!);
    await rows.nth(i).getByRole('radio', { name: verdict, exact: true }).click();
  }
  await expect(page.getByTestId('progress')).toHaveText(t.onboarding.progressDone(10));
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
    await expect(card.getByTestId('film-poster')).toBeVisible();
    // The line opens with a visually hidden "Why this film: "; the reason itself follows it.
    await expect(card.getByTestId('film-why')).toHaveText(new RegExp(`^${t.card.whyIntro}\\S`));
    expect(loved).not.toContain(await card.getByRole('heading').textContent());
  }
});

// The `dated` project runs this on the server whose request day is 2024-06-01.
test('a fresh film has one of the first two cards, with the mark and the release @dated', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(`^${t.moods.calm_beautiful.label}`) }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards).toHaveCount(5);
  const titles = await cards.getByRole('heading').allTextContents();
  const at = titles.indexOf('Perfect Days');
  expect([0, 1]).toContain(at);
  for (const [i, card] of (await cards.all()).entries()) {
    const [mark, release] = [card.locator('.card-meta'), card.getByTestId('film-why')];
    if (i === at) {
      await expect(mark).toContainText(`2023 · ${t.card.fresh} · `);
      await expect(release).toHaveText(new RegExp(`^${t.card.whyIntro}${t.reasons.released('2023-05-25')}`));
    } else {
      await expect(mark).not.toContainText(t.card.fresh);
      await expect(release).not.toContainText('Released in');
    }
  }
});

test('free text with a runtime limit returns films inside the limit', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('filters-toggle').click();
  await page.getByRole('radio', { name: '≤ 120 min' }).check();
  await page.getByLabel('Or describe it').fill('a dark thriller');
  await page.getByRole('button', { name: 'Find films' }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('list', { name: 'Understood' })).toContainText('Genre: Thriller');
  for (const meta of await page.locator('.card-meta').allTextContents()) {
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
