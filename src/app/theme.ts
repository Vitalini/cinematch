/**
 * The theme choice: System (no stored value), Light or Dark. The page colours live in
 * src/styles/tokens.css; the two page backgrounds are repeated here for the `theme-color`
 * meta tags, which cannot read CSS.
 */
export const THEME_KEY = 'cinematch.theme';
export const THEMES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEMES)[number];

/** The page background per theme; keep in step with `--bg` in tokens.css and the manifest. */
export const THEME_BG = { light: '#f4eee4', dark: '#15120f' } as const;

/**
 * Runs in <head> before the first paint: applies a stored Light or Dark choice, so the page
 * never flashes the other theme. System needs nothing: the CSS follows the OS setting.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;
