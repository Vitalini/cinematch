/**
 * The theme choice: System, Light or Dark. With nothing stored a page is dark. The page colours live in
 * src/styles/tokens.css; the two page backgrounds are repeated here for the `theme-color`
 * meta tags, which cannot read CSS.
 */
export const THEME_KEY = 'cinematch.theme';
export const THEMES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEMES)[number];

/** The theme of a new visitor, whatever the device prefers; the server sends it on <html>. */
export const DEFAULT_THEME = 'dark';

/** The page background per theme; keep in step with `--bg` in tokens.css and the manifest. */
export const THEME_BG = { light: '#f6f5f3', dark: '#0e0e15' } as const;

/**
 * Runs in <head> before the first paint: applies a stored Light or System choice, so the page
 * never flashes the other theme. System takes the attribute away: the CSS then follows the device.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light')document.documentElement.dataset.theme=t;else if(t==='system')delete document.documentElement.dataset.theme}catch(e){}`;
