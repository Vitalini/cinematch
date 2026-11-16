import { expect, test } from '@playwright/test';

test('a first visit goes through onboarding, then a mood gives five cards with reasons', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('first-run')).toBeVisible();
  await page.getByRole('link', { name: 'Teach it your taste' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);

  const rows = page.getByTestId('onboarding-film');
  await expect(rows).toHaveCount(15);
  const loved: string[] = [];
  for (let i = 0; i < 10; i++) {
    const verdict = i < 3 ? 'Love' : i < 5 ? 'Not for me' : "Haven't seen";
    if (i < 3) loved.push((await rows.nth(i).getByRole('heading').textContent())!);
    await rows.nth(i).getByRole('radio', { name: verdict, exact: true }).click();
  }
  await expect(page.getByTestId('progress')).toHaveText('10 marked');
  await page.getByTestId('onboarding-continue').click();

  await expect(page).toHaveURL(/\/$/);
  // 3 loved and 2 disliked films shape the taste; "Haven't seen" marks do not.
  await expect(page.getByText('Tuned by 5 films you loved, disliked or added to your list.')).toBeVisible();
  // Where the count is shown, the page says why a seen film rated under 8 is not in it.
  await expect(page.getByTestId('taste-neutral')).toHaveText('Films you saw and rated under 8 stay out of your picks but do not tune them.');
  await expect(page.getByTestId('first-run')).toHaveCount(0);

  await page.getByRole('button', { name: /^Cozy/ }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards).toHaveCount(5);
  for (const card of await cards.all()) {
    await expect(card.getByTestId('film-poster')).toBeVisible();
    await expect(card.getByTestId('film-why')).not.toBeEmpty();
    expect(loved).not.toContain(await card.getByRole('heading').textContent());
  }
});

test('free text with a runtime limit returns films inside the limit', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: '≤ 120 min' }).check();
  await page.getByLabel('Or describe it').fill('a dark thriller');
  await page.getByRole('button', { name: 'Find films' }).click();
  const cards = page.getByTestId('film-card');
  await expect(cards.first()).toBeVisible({ timeout: 45_000 });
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
