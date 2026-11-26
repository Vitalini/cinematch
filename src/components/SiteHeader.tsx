'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { t } from '../i18n/index.ts';

const LINKS = [
  { href: '/', label: t.nav.tonight },
  { href: '/similar', label: t.nav.similar },
  { href: '/list', label: t.nav.list },
  { href: '/history', label: t.nav.history },
  { href: '/onboarding', label: t.nav.taste },
  { href: '/about', label: t.nav.about },
] as const;

export function SiteHeader() {
  const path = usePathname();
  return (
    <header className="site-header">
      <Link href="/" className="wordmark">
        <svg className="wordmark-mark" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="1" y="1" width="30" height="30" rx="8" fill="#f2b84b" />
          <path d="M9 10.5h14M9 16h14M9 21.5h8" stroke="#241a06" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="22.5" cy="21.5" r="2.2" fill="#241a06" />
        </svg>
        <span>{t.app.name}</span>
        <span className="wordmark-sub">{t.app.tagline}</span>
      </Link>
      <nav className="site-nav" aria-label={t.nav.label}>
        <ul>
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} aria-current={path === l.href ? 'page' : undefined}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
