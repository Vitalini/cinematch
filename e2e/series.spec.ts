import { expect, test } from '@playwright/test';

test('a series from search: two of five seasons, then the stats split and the history', async ({ page }) => {
  await page.goto('/search?q=breaking%20bad');
  const card = page.getByTestId('series-card').filter({ hasText: 'Breaking Bad' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Series');
  await expect(card.getByTestId('series-meta')).toContainText('5 seasons · 62 episodes · about 45 min per episode');

  await card.getByRole('button', { name: 'Some seasons' }).click();
  await expect(card.getByTestId('seasons-seen')).toHaveText('1 of 5');
  await card.getByRole('button', { name: 'Skip' }).click();
  await card.getByRole('button', { name: 'One season more' }).click();
  await expect(card.getByTestId('seasons-seen')).toHaveText('2 of 5');
  await expect(card.getByRole('button', { name: 'Seen in full' })).toHaveAttribute('aria-pressed', 'false');

  // Reload: the progress comes back from the server.
  await page.reload();
  await expect(page.getByTestId('series-card').filter({ hasText: 'Breaking Bad' }).getByTestId('seasons-seen')).toHaveText('2 of 5');

  await page.request.post('/api/v1/reactions', { data: { filmId: 'Q190525', kind: 'seen' } }); // Memento, 113 min
  await page.goto('/stats');
  // 2 of 5 seasons of 62 episodes: 25 episodes × 45 min = 1,125 min.
  await expect(page.getByTestId('time-films')).toContainText('1 h 53 min');
  await expect(page.getByTestId('time-series')).toContainText('about 18 h 45 min');
  await expect(page.getByTestId('time-total')).toContainText('about 20 h 38 min');
  await expect(page.getByTestId('stat-films')).toContainText('1 film · 1 series');

  await page.goto('/history');
  const row = page.getByTestId('history-series').getByTestId('list-series').filter({ hasText: 'Breaking Bad' });
  await expect(row).toContainText('2 of 5 seasons seen');
  // The rating and Remove stay on one line at 390 and 360 px.
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    const remove = await row.getByRole('button', { name: 'Remove Breaking Bad' }).boundingBox();
    const rating = await row.getByTestId('series-rating-select').boundingBox();
    expect(Math.abs(remove!.y - rating!.y), `at ${width} px`).toBeLessThan(2);
    expect(remove!.x + remove!.width, `at ${width} px`).toBeLessThanOrEqual(width);
  }
  await row.getByRole('button', { name: 'Remove Breaking Bad' }).click();
  await expect(page.getByTestId('history-series')).toContainText('No series yet');
});

test('seen in full with a rating, a second tap takes it off', async ({ page }) => {
  await page.goto('/search?q=friends');
  const card = page.getByTestId('series-card').filter({ hasText: 'Friends' });
  await card.getByRole('button', { name: 'Seen in full' }).click();
  await expect(card.getByRole('button', { name: 'Seen in full' })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: '9 out of 10' }).click();
  await expect(card).toContainText('Your rating 9/10');

  await page.goto('/stats');
  await expect(page.getByTestId('stat-films')).toContainText('1 series');
  await expect(page.getByTestId('stat-average')).toContainText('9.0');

  await page.goto('/search?q=friends');
  const again = page.getByTestId('series-card').filter({ hasText: 'Friends' });
  await expect(again.getByRole('button', { name: 'Seen in full' })).toHaveAttribute('aria-pressed', 'true');
  await again.getByRole('button', { name: 'Seen in full' }).click();
  await expect(again.getByRole('button', { name: 'Seen in full' })).toHaveAttribute('aria-pressed', 'false');
  await page.goto('/stats');
  await expect(page.getByTestId('stats-empty')).toBeVisible();
});

test('the undo of a first series mark also closes the rating offer', async ({ page }) => {
  await page.goto('/search?q=friends');
  const card = page.getByTestId('series-card').filter({ hasText: 'Friends' });
  await card.getByRole('button', { name: 'Seen in full' }).click();
  await expect(card.getByRole('button', { name: '9 out of 10' })).toBeVisible();
  await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).click();
  await expect(card.getByRole('button', { name: 'Seen in full' })).toHaveAttribute('aria-pressed', 'false');
  await expect(card.getByRole('button', { name: '9 out of 10' })).toHaveCount(0);
});
