import { THEME_BG, THEME_KEY, type ThemeChoice } from '../app/theme.ts';

export const readTheme = (): ThemeChoice => {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
};

/** Points the browser's `theme-color` at the chosen theme; System restores the per-scheme values. */
export function syncThemeColor(choice: ThemeChoice): void {
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    m.content = THEME_BG[choice === 'system' ? (m.media.includes('dark') ? 'dark' : 'light') : choice];
  });
}

/** Shows the theme at once and keeps it in this browser for the next visit. */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Private mode: the choice holds for this visit only.
  }
  syncThemeColor(choice);
}
