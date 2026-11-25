'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { THEME_BG, THEME_KEY, THEMES, type ThemeChoice } from '../app/theme.ts';
import { t } from '../i18n/index.ts';

const ICONS = { system: Monitor, light: Sun, dark: Moon } as const;
/** Tells every theme control on the page (the header has one per screen width) about a new choice. */
const CHANGED = 'cinematch:theme';

const readChoice = (): ThemeChoice => {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
};

/** Points the browser's `theme-color` at the chosen theme; System restores the per-scheme values. */
function syncThemeColor(choice: ThemeChoice) {
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((m) => {
    const scheme = m.media.includes('dark') ? 'dark' : 'light';
    m.content = THEME_BG[choice === 'system' ? scheme : choice];
  });
}

/** System, Light or Dark. The choice is kept on this device and applied before the first paint. */
export function ThemeControl() {
  const name = useId();
  const [choice, setChoice] = useState<ThemeChoice>('system');

  useEffect(() => {
    const stored = readChoice();
    setChoice(stored);
    syncThemeColor(stored);
    const follow = (e: Event) => setChoice((e as CustomEvent<ThemeChoice>).detail);
    window.addEventListener(CHANGED, follow);
    return () => window.removeEventListener(CHANGED, follow);
  }, []);

  const choose = (next: ThemeChoice) => {
    setChoice(next);
    const root = document.documentElement;
    if (next === 'system') delete root.dataset.theme;
    else root.dataset.theme = next;
    try {
      if (next === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {
      // Private mode: the choice holds for this visit only.
    }
    syncThemeColor(next);
    window.dispatchEvent(new CustomEvent(CHANGED, { detail: next }));
  };

  return (
    <fieldset className="theme-control">
      <legend className="visually-hidden">{t.theme.legend}</legend>
      {THEMES.map((v) => {
        const Icon = ICONS[v];
        return (
          <label key={v} className="theme-option" title={t.theme[v]}>
            <input type="radio" name={name} value={v} checked={choice === v} onChange={() => choose(v)} />
            <Icon className="icon" aria-hidden="true" />
            <span className="visually-hidden">{t.theme[v]}</span>
          </label>
        );
      })}
    </fieldset>
  );
}
