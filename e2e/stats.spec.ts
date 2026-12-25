import { aboutSentence } from '../src/components/about-sentence.ts';
import { EMPTY_ABOUT, type AboutYou } from '../src/server/about-answers.ts';
import { t } from '../src/i18n/index.ts';
import { expect, test } from '@playwright/test';
import { startProfile } from './profile-helpers.ts';

/** Fixture films with their runtimes; four with legacy numeric ratings. */
const MARKS = [
  { id: 'Q39571', title: 'My Neighbor Totoro', rating: 9 }, // 86 min
  { id: 'Q196602', title: "Kiki's Delivery Service", rating: 8 }, // 103 min
  { id: 'Q190525', title: 'Memento', rating: 7 }, // 113 min
  { id: 'Q20382729', title: 'Arrival' }, // 116 min
  { id: 'Q60834962', title: 'Dune', rating: 3 }, // 155 min
  { id: 'Q108006', title: 'Speed' }, // 116 min
];

test('a new profile sees the empty state, and six seen films fill the numbers', async ({ page }) => {
  await page.goto('/stats');
  await expect(page.getByTestId('stats-empty')).toContainText(t.stats.emptyTitle);
  await expect(page.getByTestId('stats-empty').getByRole('link', { name: t.stats.toTaste })).toBeVisible();

  await startProfile(page);
  for (const m of MARKS) {
    const res = await page.request.post('/api/v1/reactions', { data: { filmId: m.id, kind: 'seen', ...(m.rating ? { rating: m.rating } : {}) } });
    expect(res.status()).toBe(200);
  }
  await page.reload();
  await expect(page.getByTestId('stat-films')).toContainText('6');
  // 86 + 103 + 113 + 116 + 155 + 116 = 689 minutes.
  await expect(page.getByTestId('stat-time')).toContainText('11 h 29 min');
  await expect(page.getByTestId('stat-time')).toContainText('11 hours in all');
  await expect(page.getByTestId('stats-series-ratings')).toHaveCount(0);
  await expect(page.getByTestId('stats')).not.toContainText(t.stats.emptyTitle);
  const split = page.getByTestId('stats-film-ratings');
  for (const [level, count, percent] of [['loved', 2, 33], ['ok', 3, 50], ['not_for_me', 1, 17]] as const) {
    await expect(split.locator(`[data-level="${level}"]`)).toContainText(t.rating[level]);
    await expect(split.locator(`[data-level="${level}"]`)).toContainText(t.stats.levelCount(count, percent));
  }
  await expect(page.getByTestId('stats-most-loved')).toContainText(t.stats.mostLovedTitle);
  await expect(page.getByTestId('badges')).toBeVisible();
  await expect(page.getByTestId('badge').first().getByTestId('badge-progress')).toHaveText(/[1-9]\/10/);
  await expect(page.getByTestId('stats-earn-badges')).toHaveAttribute('href', '/onboarding');

  await expect(page.getByTestId('stats-directors').getByTestId('by-count')).toContainText('Hayao Miyazaki');
  // The fixture stores no cast, so the actors section explains its minimum.
  await expect(page.getByTestId('stats-actors')).toContainText('A name shows up once you have seen 2 titles with them.');
  await expect(page.getByTestId('stats-decades')).toContainText('1980s');
});

test('under five seen films the favourites wait for more marks', async ({ page }) => {
  await page.goto('/stats');
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  await startProfile(page);
  await page.request.post('/api/v1/reactions', { data: { filmId: MARKS[0]!.id, kind: 'seen' } });
  await page.reload();
  await expect(page.getByTestId('stats-low-data')).toHaveText(t.stats.lowData(4));
  await expect(page.getByTestId('stats-genres')).toHaveCount(0);
  await expect(page.getByTestId('stats-most-loved')).toHaveCount(0);
});

test('the starting point invites answers, then shows the sentence and links to edit', async ({ page }) => {
  await page.goto('/stats');
  const block = page.getByTestId('stats-about');
  await expect(block.getByTestId('about-summary-text')).toHaveText(t.aboutYou.inviteLead);
  await expect(block.getByRole('link', { name: t.aboutYou.invite })).toHaveAttribute('href', '/onboarding?about=edit');
  const about: AboutYou = { ...EMPTY_ABOUT, lovedGenres: ['comedy'], intensity: 'gentle' };
  await startProfile(page);
  expect((await page.request.patch('/api/v1/profile', { data: { birthYear: 1990, about } })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  await expect(block.getByTestId('about-summary-text')).toHaveText(aboutSentence(about)!);
  expect((await page.request.post('/api/v1/reactions', { data: { filmId: MARKS[0]!.id, kind: 'seen' } })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId('stats')).toBeVisible();
  await expect(block.getByTestId('about-summary-text')).toHaveText(aboutSentence(about)!);
  await expect(block).not.toContainText('1990');
  await expect(block.getByRole('link', { name: t.aboutYou.edit, exact: true })).toHaveAttribute('href', '/onboarding?about=edit');
  await block.getByTestId('about-edit').click();
  await expect(page.getByTestId('about-step')).toHaveAttribute('data-mode', 'edit');
  await expect(page.getByTestId('about-year-input')).toHaveValue('1990');
});
