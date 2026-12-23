import { expect, test } from '@playwright/test';
import { mutation } from './admin-helpers.ts';

test('title search, kind and missing-axes filters, sorting and paging use the real catalog', async ({ page }) => {
  await page.goto('/admin/titles');
  const table = page.getByRole('table', { name: 'Titles', exact: true });
  await expect(table.getByRole('button', { name: /^Edit / })).toHaveCount(50);
  const first = await table.getByRole('button', { name: /^Edit / }).first().getAttribute('aria-label');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Page 2 of 2', { exact: true })).toBeVisible();
  await expect(table.getByRole('button', { name: first!, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(page.getByText('Page 1 of 2', { exact: true })).toBeVisible();
  const sorted = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/admin/titles' && new URL(r.url()).searchParams.get('sort') === 'title');
  await page.getByLabel('Sort by', { exact: true }).selectOption('title');
  const sortedRows = (await (await sorted).json()).rows as { title: string }[];
  await expect(table.getByRole('button', { name: /^Edit / }).first()).toHaveAttribute('aria-label', `Edit ${sortedRows[0]!.title}`);
  expect(sortedRows[0]!.title).not.toBe(first!.replace(/^Edit /, ''));
  await page.getByRole('group', { name: 'Kind', exact: true }).getByRole('button', { name: 'Films', exact: true }).click();
  await page.getByRole('button', { name: 'No mood axes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No titles match' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('searchbox', { name: 'Search titles', exact: true }).fill('Arrival');
  await expect(table.getByRole('button', { name: 'Edit Arrival', exact: true })).toBeVisible();
  await expect(table.getByRole('button', { name: /^Edit / })).toHaveCount(1);
});

test('a mood edit shows its source, reset restores it, and hiding removes a title from public search', async ({ page, baseURL }) => {
  const path = '/titles/film/Q20382729';
  await page.goto('/admin/titles?q=Arrival&open=film:Q20382729');
  const editor = page.getByRole('complementary', { name: 'Arrival', exact: true });
  const tone = editor.getByRole('slider', { name: 'Tone', exact: true });
  await expect(tone).toBeVisible();
  const source = await tone.inputValue();
  const next = source === '5' ? '1' : '5';
  try {
    await tone.fill(next);
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor.getByText('Edited', { exact: true })).toBeVisible();
    await expect(editor.getByText(`Source: ${source}`, { exact: true })).toBeVisible();
    await page.reload();
    await expect(tone).toHaveValue(next);
    await editor.getByRole('button', { name: 'Reset to source', exact: true }).click();
    await expect(tone).toHaveValue(source);
    await expect(editor.getByText('Edited', { exact: true })).toHaveCount(0);
    await editor.getByRole('switch', { name: /Hide from picks/ }).check();
    await expect(editor.getByRole('switch', { name: /Hide from picks/ })).toBeChecked();
    await editor.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Titles', exact: true }).getByText('Hidden', { exact: true })).toBeVisible();
    await page.goto('/search?q=Arrival');
    await expect(page.getByTestId('search-empty')).toBeVisible();
    await expect(page.getByTestId('search-film')).toHaveCount(0);
    const onboarding = await page.request.get('/api/v1/onboarding');
    expect(await onboarding.text()).not.toContain('Q20382729');
    const picks = await page.request.post('/api/v1/recommend', { data: { moodId: 'mind_bending', k: 5 } });
    expect(picks.ok()).toBe(true);
    expect(await picks.text()).not.toContain('Q20382729');
    await page.goto('/admin/titles?q=Arrival&open=film:Q20382729');
    await editor.getByRole('button', { name: 'Reset all fields to source' }).click();
    await expect(editor.getByRole('switch', { name: /Hide from picks/ })).not.toBeChecked();
    await page.goto('/search?q=Arrival');
    await expect(page.getByTestId('search-film').getByRole('heading', { name: 'Arrival', exact: true })).toBeVisible();
  } finally {
    expect((await mutation(page.request, baseURL!, path, { reset: true }, 'PATCH')).ok()).toBe(true);
  }
});

test('evaluation titles offer hiding instead of deletion', async ({ page }) => {
  await page.goto('/admin/titles?q=Arrival&open=film:Q20382729');
  const editor = page.getByRole('complementary', { name: 'Arrival', exact: true });
  await expect(editor.getByText('An evaluation set uses this title. Hide it instead of deleting it.', { exact: true })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Delete title', exact: true })).toHaveCount(0);
});
