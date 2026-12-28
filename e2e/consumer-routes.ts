import { expect, type Page } from '@playwright/test';
import { startProfile } from './profile-helpers.ts';

/** Every consumer screen, with the element that shows it has loaded; the last address has no page. */
export const CONSUMER_ROUTES: ReadonlyArray<readonly [path: string, ready: string]> = [
  ['/', '.taste-note'],
  ['/search?q=the', '[data-testid="search-film"]'],
  ['/onboarding', '[data-testid="onboarding-film"]'],
  ['/onboarding?about=edit', '[data-testid="about-step"]'],
  ['/list', '[data-testid="list-film"]'],
  ['/list?view=history', '[data-testid="list-film"]'],
  ['/?like=Q20382729', '[data-testid="film-card"]'],
  ['/stats', '[data-testid="stats-film-ratings"]'],
  ['/you', '[data-testid="you"][data-state="ready"] [data-testid="badge"]'],
  ['/you/hidden', '[data-testid="hidden-film"]'],
  ['/you/data', '[data-testid="reset"]'],
  ['/new-releases', '[data-testid="release-list"][aria-busy="false"]'],
  ['/new-releases?view=soon', '[data-testid="release-list"][aria-busy="false"]'],
  ['/about', 'h1'],
  ['/no-such-page', 'h1'],
];

/** Leaves the first questions and marks films, so no screen shows its empty state. */
export async function fillProfile(page: Page) {
  await page.goto('/onboarding');
  await page.getByTestId('about-skip').click();
  await expect(page.getByTestId('onboarding-film').first()).toBeVisible();
  await startProfile(page);
  for (const [filmId, data] of [
    ['Q39571', { kind: 'seen', rating: 9 }],
    ['Q196602', { kind: 'seen', rating: 8 }],
    ['Q190525', { kind: 'seen', rating: 7 }],
    ['Q60834962', { kind: 'seen', rating: 3 }],
    ['Q108006', { kind: 'seen' }],
    ['Q20382729', { kind: 'watchlist' }],
    ['Q190908', { kind: 'hide' }],
  ] as const) {
    expect((await page.request.post('/api/v1/reactions', { data: { filmId, ...data } })).ok()).toBe(true);
  }
}

export async function openRoute(page: Page, [path, ready]: (typeof CONSUMER_ROUTES)[number]) {
  await page.goto(path);
  await expect(page.locator(ready).first()).toBeVisible();
}
