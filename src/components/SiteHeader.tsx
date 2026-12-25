'use client';

import { Bookmark, Clapperboard, Moon, Search, SlidersHorizontal, Sun, User } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { t } from '../i18n/index.ts';
import { TAB_HREF, tabOf, type TabId } from './tabs.ts';
import { applyTheme, readTheme, syncThemeColor, useDark } from './theme-choice.ts';

const ICONS = { tonight: Clapperboard, taste: SlidersHorizontal, list: Bookmark, search: Search, you: User };
const TABS = (Object.keys(TAB_HREF) as TabId[]).map((id) => ({ id, Icon: ICONS[id] }));

/** The mark next to the name: an open ring with a play shape. `scripts/icons.ts` draws the same shapes. */
function Mark() {
  return (
    <svg className="wordmark-mark" viewBox="0 0 40 40" fill="currentColor" aria-hidden="true">
      <path d="M31 6A17 17 0 1 0 31 34L24 26A7 7 0 1 1 24 14Z" />
      <path d="M20 12L35 20L20 28Z" />
    </svg>
  );
}

/** Changes to the other theme; it shows the one it leads to. */
function ThemeButton() {
  const dark = useDark();
  const Icon = dark ? Sun : Moon;
  return (
    <button type="button" className="theme-button" aria-label={dark ? t.theme.toLight : t.theme.toDark} onClick={() => applyTheme(dark ? 'light' : 'dark')} data-testid="theme-button">
      <Icon className="icon" aria-hidden="true" />
    </button>
  );
}

function TabLinks({ current }: { current: TabId | null }) {
  return (
    <ul>
      {TABS.map(({ id, Icon }) => (
        <li key={id}>
          <Link href={TAB_HREF[id]} aria-current={current === id ? 'page' : undefined}>
            <Icon className="icon" aria-hidden="true" />
            <span>{t.nav[id]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function QueryTabs({ path }: { path: string }) {
  return <TabLinks current={tabOf(path, useSearchParams().get('about') === 'edit')} />;
}

/** The name, the five places and the theme button: the places are a dock at the bottom of a phone, a pill in the top bar on a laptop. */
export function SiteHeader() {
  const path = usePathname();
  useEffect(() => syncThemeColor(readTheme()), []);
  return (
    <header className="site-header">
      <div className="masthead">
        <Link href="/" className="wordmark">
          <Mark />
          <span className="wordmark-name">{t.app.name}</span>
        </Link>
        <nav className="site-nav" aria-label={t.nav.label}>
          {/* A static page has no query until it runs in the browser: the path alone marks the tab before that. */}
          <Suspense fallback={<TabLinks current={tabOf(path)} />}>
            <QueryTabs path={path} />
          </Suspense>
        </nav>
        <ThemeButton />
      </div>
    </header>
  );
}
