import { EMPTY_ABOUT } from '../src/server/about-answers.ts';
import { t } from '../src/i18n/index.ts';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { confirmTyped, createProfile, mutation, profileRow } from './admin-helpers.ts';
import { searchRow } from './lists.ts';
import { pickTitles } from './pick-helpers.ts';
import { startProfile } from './profile-helpers.ts';
import { openTaste, ratingOf, showAllFilms, tasteRows } from './taste.ts';

test('rename, export, reset, import, switch device and delete a profile with typed confirmation', async ({ page, baseURL }, testInfo) => {
  const id = await createProfile(page.request, baseURL!, 'Admin marks fixture');
  const name = 'Renamed marks fixture';
  try {
    await page.goto('/admin/profiles');
    await profileRow(page, 'Admin marks fixture').getByRole('button', { name: 'Rename', exact: true }).click();
    await page.getByRole('textbox', { name: 'Profile name' }).fill(name);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const row = profileRow(page, name);
    await expect(row.locator('[data-label="Film marks"]')).toHaveText('1');
    await expect(row.locator('[data-label="Ratings"]')).toHaveText('1');
    const downloading = page.waitForEvent('download');
    await row.getByRole('link', { name: 'Export marks' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(`cinematch-profile-${id}.json`);
    const file = testInfo.outputPath('marks.json');
    await download.saveAs(file);
    const exported = JSON.parse(await readFile(file, 'utf8'));
    expect(exported).toMatchObject({ format: 'cinematch-profile-marks', version: 1, label: name, reactions: [{ filmId: 'Q20382729', kind: 'seen', rating: 8 }] });
    await row.getByRole('button', { name: 'Reset marks' }).click();
    await confirmTyped(page, 'Reset marks', name);
    await expect(row.locator('[data-label="Film marks"]')).toHaveText('0');
    await expect(row.locator('[data-label="Ratings"]')).toHaveText('0');
    await page.getByLabel('Import into', { exact: true }).selectOption(id);
    await page.getByLabel('Marks JSON file', { exact: true }).setInputFiles(file);
    await expect(page.getByText(/^File preview: 1 film events and 0 series marks/)).toBeVisible();
    await page.getByRole('button', { name: 'Import marks', exact: true }).click();
    await expect(page.getByText('Imported 1; skipped 0 older or duplicate marks; skipped 0 unknown titles.', { exact: true })).toBeVisible();
    await expect(row.locator('[data-label="Film marks"]')).toHaveText('1');
    await row.getByRole('button', { name: 'Use on this device' }).click();
    await expect(page.getByTestId('admin-notice')).toContainText('This device now uses the selected profile.');
    await page.goto('/list?view=history');
    await expect(page.getByTestId('history').getByTestId('list-film').filter({ hasText: 'Arrival' })).toBeVisible();
    await page.goto('/admin/profiles');
    await row.getByRole('button', { name: 'Delete profile' }).click();
    await confirmTyped(page, 'Delete profile', name);
    await expect(row).toHaveCount(0);
  } finally {
    const response = await mutation(page.request, baseURL!, `/profiles/${id}`, {}, 'DELETE');
    expect([200, 404]).toContain(response.status());
  }
});

test('marks saved through onboarding appear in the admin profile counts', async ({ page, baseURL }) => {
  const name = 'Onboarding profile fixture';
  const id = await createProfile(page.request, baseURL!, name);
  try {
    expect((await mutation(page.request, baseURL!, `/profiles/${id}/marks`, {}, 'DELETE')).ok()).toBe(true);
    expect((await mutation(page.request, baseURL!, `/profiles/${id}/device`)).ok()).toBe(true);
    const rows = await openTaste(page);
    await showAllFilms(page);
    for (let i = 0; i < 10; i++) await rows.nth(i).getByRole('radio', { name: t.rating.ok, exact: true }).click();
    await page.getByTestId('onboarding-continue').click();
    await expect(page).toHaveURL(/\/$/);
    expect((await page.request.patch('/api/v1/profile', { data: { birthYear: 2016, about: { ...EMPTY_ABOUT, lovedGenres: ['comedy'], intensity: 'gentle' } } })).ok()).toBe(true);
    await page.goto('/admin/profiles');
    const row = profileRow(page, name);
    await expect(row.locator('[data-label="Age"]')).toHaveText(t.admin.profiles.ageBands.under_13);
    await expect(row).not.toContainText('2016');
    await expect(row.locator(`[data-label="${t.admin.profiles.about}"]`)).toHaveText(t.admin.profiles.aboutFilled);
    await expect(row).not.toContainText(t.themes.comedy.label);
    await expect(row).not.toContainText('comedy');
    await expect(row).not.toContainText('gentle');
    await expect(row.locator('[data-label="Film marks"]')).toHaveText('10');
    await expect(row.locator('[data-label="Ratings"]')).toHaveText('10');
  } finally {
    expect((await mutation(page.request, baseURL!, `/profiles/${id}`, {}, 'DELETE')).ok()).toBe(true);
  }
});

test('after "Use on this device" Tonight and Search start with nothing of the profile before', async ({ page, baseURL }) => {
  const name = 'Second person fixture';
  const id = await createProfile(page.request, baseURL!, name);
  const tab = (label: string) => page.getByRole('navigation', { name: t.nav.label }).getByRole('link', { name: label, exact: true }).click();
  try {
    await startProfile(page);
    await page.goto('/admin/profiles');
    await tab(t.nav.tonight);
    await page.getByRole('button', { name: /^Cozy/ }).click();
    await expect(pickTitles(page)).toHaveCount(5);
    await tab(t.nav.search);
    await page.getByLabel(t.search.fieldLabel).fill('memento');
    await page.getByLabel(t.search.fieldLabel).press('Enter');
    await expect(searchRow(page, 'Memento')).toBeVisible();
    // Back, as a page load would clear the memory that this test is about.
    await page.goBack();
    await expect(page.getByTestId('folded-name')).toHaveText('Cozy');
    await page.goBack();
    await profileRow(page, name).getByRole('button', { name: t.admin.profiles.device }).click();
    await expect(page.getByTestId('admin-notice')).toContainText(t.admin.profiles.deviceDone);
    await tab(t.nav.search);
    await expect(page.getByLabel(t.search.fieldLabel)).toHaveValue('');
    await expect.soft(page.getByTestId('recent-searches')).toHaveCount(0);
    await tab(t.nav.tonight);
    await expect(page.locator('[data-mood="cozy"]')).toBeVisible();
    await expect(page.getByTestId('folded-name')).toHaveCount(0);
  } finally {
    expect((await mutation(page.request, baseURL!, `/profiles/${id}`, {}, 'DELETE')).ok()).toBe(true);
  }
});

test('a rating that still waits in another tab does not go to the profile chosen with "Use on this device"', async ({ page, baseURL }) => {
  const name = 'Waiting rating fixture';
  const id = await createProfile(page.request, baseURL!, name);
  try {
    await startProfile(page);
    const other = await page.context().newPage();
    await openTaste(other);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let sent = 0;
    await other.route('**/api/v1/reactions', async (route) => {
      sent++;
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    for (const n of [0, 1]) await ratingOf(tasteRows(other).nth(n), t.rating.loved).click();
    await expect.poll(() => sent).toBe(1);
    await page.goto('/admin/profiles');
    await profileRow(page, name).getByRole('button', { name: t.admin.profiles.device }).click();
    await expect(page.getByTestId('admin-notice')).toContainText(t.admin.profiles.deviceDone);
    // The other tab loads again when its saves have ended.
    const loaded = other.waitForEvent('load');
    release();
    await loaded;
    expect(sent).toBe(1);
    // Only the mark that `createProfile` gave it.
    const { history } = await (await page.request.get('/api/v1/profile/lists')).json();
    expect(history.map((e: { film: { title: string } }) => e.film.title)).toEqual(['Arrival']);
    await other.close();
  } finally {
    expect((await mutation(page.request, baseURL!, `/profiles/${id}`, {}, 'DELETE')).ok()).toBe(true);
  }
});
