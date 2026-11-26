import { expect, test } from '@playwright/test';

/** Fixture films with their runtimes; three of them rated. */
const MARKS = [
  { id: 'Q39571', title: 'My Neighbor Totoro', rating: 9 }, // 86 min
  { id: 'Q196602', title: "Kiki's Delivery Service", rating: 8 }, // 103 min
  { id: 'Q190525', title: 'Memento', rating: 7 }, // 113 min
  { id: 'Q20382729', title: 'Arrival' }, // 116 min
  { id: 'Q60834962', title: 'Dune' }, // 155 min
  { id: 'Q108006', title: 'Speed' }, // 116 min
];

test('a new profile sees the empty state, and six seen films fill the numbers', async ({ page }) => {
  await page.goto('/stats');
  await expect(page.getByTestId('stats-empty')).toContainText('Nothing counted yet');
  await expect(page.getByTestId('stats-empty').getByRole('link', { name: 'Mark films you know' })).toBeVisible();

  for (const m of MARKS) {
    const res = await page.request.post('/api/v1/reactions', { data: { filmId: m.id, kind: 'seen', ...(m.rating ? { rating: m.rating } : {}) } });
    expect(res.status()).toBe(200);
  }
  await page.reload();
  await expect(page.getByTestId('stat-films')).toContainText('6');
  // 86 + 103 + 113 + 116 + 155 + 116 = 689 minutes.
  await expect(page.getByTestId('stat-time')).toContainText('11 h 29 min');
  await expect(page.getByTestId('stat-time')).toContainText('11 hours in all');
  await expect(page.getByTestId('stat-average')).toContainText('8.0');
  await expect(page.getByTestId('stat-average')).toContainText('from 3 rated titles');
  const histogram = page.getByTestId('stats-histogram');
  for (const r of [7, 8, 9]) await expect(histogram.getByLabel(`${r} out of 10: 1 title`, { exact: true })).toHaveCount(1);
  await expect(histogram.getByLabel('10 out of 10: 0 titles', { exact: true })).toHaveCount(1);

  await expect(page.getByTestId('stats-directors').getByTestId('by-count')).toContainText('Hayao Miyazaki');
  // The fixture stores no cast, so the actors section explains its minimum.
  await expect(page.getByTestId('stats-actors')).toContainText('A name shows up once you have seen 2 titles with them.');
  await expect(page.getByTestId('stats-decades')).toContainText('1980s');
});

test('under five seen films the favourites wait for more marks', async ({ page }) => {
  await page.goto('/stats');
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  await page.request.post('/api/v1/reactions', { data: { filmId: MARKS[0]!.id, kind: 'seen' } });
  await page.reload();
  await expect(page.getByTestId('stats-low-data')).toHaveText('Mark 4 more titles as seen to see your favourites.');
  await expect(page.getByTestId('stats-genres')).toHaveCount(0);
});
