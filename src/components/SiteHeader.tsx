'use client';

import { Bookmark, Clapperboard, History, Info, Layers, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { t } from '../i18n/index.ts';
import { ThemeControl } from './ThemeControl.tsx';

const LINKS = [
  { href: '/', label: t.nav.tonight, Icon: Clapperboard },
  { href: '/similar', label: t.nav.similar, Icon: Layers },
  { href: '/list', label: t.nav.list, Icon: Bookmark },
  { href: '/history', label: t.nav.history, Icon: History },
  { href: '/onboarding', label: t.nav.taste, Icon: SlidersHorizontal },
  { href: '/about', label: t.nav.about, Icon: Info },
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

/** The masthead: name and theme control; the navigation is a top bar on a desktop and a tab bar on a phone. */
export function SiteHeader() {
  const path = usePathname();
  return (
    <header className="site-header">
      <div className="masthead">
        <Link href="/" className="wordmark">
          <ReelMark />
          <span className="wordmark-name">{t.app.name}</span>
          <span className="wordmark-sub">{t.app.tagline}</span>
        </Link>
        <nav className="site-nav" aria-label={t.nav.label}>
          <ul>
            {LINKS.map(({ href, label, Icon }) => (
              <li key={href}>
                <Link href={href} aria-current={path === href ? 'page' : undefined}>
                  <Icon className="icon" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <ThemeControl />
      </div>
    </header>
  );
}
