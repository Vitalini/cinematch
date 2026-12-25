import { useSyncExternalStore } from 'react';
import { DEFAULT_THEME, THEME_BG, THEME_KEY, THEMES, type ThemeChoice } from '../app/theme.ts';

/** The choice of this visit when the browser refuses to store it (private mode). */
let unstored: ThemeChoice | null = null;

export const readTheme = (): ThemeChoice => {
  if (unstored) return unstored;
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEMES.find((theme) => theme === v) ?? DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
};

const deviceDark = () => matchMedia('(prefers-color-scheme: dark)');
const showsDark = () => {
  const choice = readTheme();
  return choice === 'system' ? deviceDark().matches : choice === 'dark';
};

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  const device = deviceDark();
  listeners.add(listener);
  device.addEventListener('change', listener);
  return () => {
    listeners.delete(listener);
    device.removeEventListener('change', listener);
  };
}

/** The choice in force; null until the browser has read it. */
export const useTheme = () => useSyncExternalStore<ThemeChoice | null>(subscribe, readTheme, () => null);

/** Whether the page shows the dark theme now, also when it follows the device. */
export const useDark = () => useSyncExternalStore(subscribe, showsDark, () => true);

/** Points the browser's `theme-color` at the chosen theme; System has one value for each scheme. */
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
    localStorage.setItem(THEME_KEY, choice);
    unstored = null;
  } catch {
    unstored = choice;
  }
  syncThemeColor(choice);
  listeners.forEach((listener) => listener());
}
