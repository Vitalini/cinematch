'use client';

import { Bookmark, Clapperboard, Search, SlidersHorizontal, User } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { t } from '../i18n/index.ts';
import { TAB_HREF, tabOf, type TabId } from './tabs.ts';
import { readTheme, syncThemeColor } from './theme-choice.ts';

const TABS = [
  { id: 'tonight', Icon: Clapperboard },
  { id: 'search', Icon: Search },
  { id: 'taste', Icon: SlidersHorizontal },
  { id: 'list', Icon: Bookmark },
  { id: 'you', Icon: User },
] as const;

/** A film reel: the mark next to the name. Colours come from the theme. */
function ReelMark() {
  return (
    <svg className="wordmark-mark" viewBox="0 0 32 32" aria-hidden="true">
      <circle className="reel" cx="16" cy="16" r="15" />
      <circle className="reel-hole" cx="16" cy="8.5" r="3.6" />
      <circle className="reel-hole" cx="23.1" cy="13.7" r="3.6" />
      <circle className="reel-hole" cx="20.4" cy="22.1" r="3.6" />
      <circle className="reel-hole" cx="11.6" cy="22.1" r="3.6" />
      <circle className="reel-hole" cx="8.9" cy="13.7" r="3.6" />
      <circle className="reel-hole" cx="16" cy="16" r="1.6" />
    </svg>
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

/** The name and the five places: a bar at the bottom of a phone, the top bar on a laptop. */
export function SiteHeader() {
  const path = usePathname();
  useEffect(() => syncThemeColor(readTheme()), []);
  return (
    <header className="site-header">
      <div className="masthead">
        <Link href="/" className="wordmark">
          <ReelMark />
          <span className="wordmark-name">{t.app.name}</span>
        </Link>
        <nav className="site-nav" aria-label={t.nav.label}>
          {/* A static page has no query until it runs in the browser: the path alone marks the tab before that. */}
          <Suspense fallback={<TabLinks current={tabOf(path)} />}>
            <QueryTabs path={path} />
          </Suspense>
        </nav>
      </div>
    </header>
  );
}
