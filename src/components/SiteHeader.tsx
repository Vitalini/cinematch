'use client';

import { BarChart3, Bookmark, Clapperboard, Ellipsis, History, Info, Layers, Search, SlidersHorizontal, Wrench } from 'lucide-react';
import Form from 'next/form';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { t } from '../i18n/index.ts';
import { ADMIN_STATUS_KEY, rememberAdminAvailable } from './admin/admin-client.ts';
import { ThemeControl } from './ThemeControl.tsx';

/** Always in the phone tab bar. */
const MAIN = [
  { href: '/', label: t.nav.tonight, Icon: Clapperboard },
  { href: '/similar', label: t.nav.similar, Icon: Layers },
  { href: '/list', label: t.nav.list, Icon: Bookmark },
  { href: '/history', label: t.nav.history, Icon: History },
  { href: '/stats', label: t.nav.stats, Icon: BarChart3 },
] as const;
/** Under "More" in the phone tab bar; in line with the rest on a desktop. */
const MORE = [
  { href: '/onboarding', label: t.nav.taste, Icon: SlidersHorizontal },
  { href: '/about', label: t.nav.about, Icon: Info },
] as const;
/** Joins "More" only when the admin is open to this browser. */
const ADMIN_LINK = { href: '/admin', label: t.nav.admin, Icon: Wrench } as const;
type NavLink = { href: string; label: string; Icon: typeof Info };

/**
 * Whether this browser may use the admin: one status call per tab session, kept in
 * sessionStorage, so public pages stay static and pay no request on later navigation.
 */
function useAdminAvailable(): boolean {
  const available = useSyncExternalStore(
    (onChange) => {
      window.addEventListener(ADMIN_STATUS_KEY, onChange);
      return () => window.removeEventListener(ADMIN_STATUS_KEY, onChange);
    },
    () => {
      try {
        return sessionStorage.getItem(ADMIN_STATUS_KEY);
      } catch {
        return '0';
      }
    },
    () => null,
  );
  useEffect(() => {
    if (available != null) return;
    fetch('/api/admin/status', { credentials: 'same-origin' })
      .then((r) => (r.ok ? (r.json() as Promise<{ available?: boolean }>) : { available: false }))
      .then((s) => rememberAdminAvailable(s.available === true))
      .catch(() => {});
  }, [available]);
  return available === '1';
}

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

/**
 * Whether the full placeholder fits the search field as laid out. Measured, not guessed from the
 * viewport: the field gives up width to the links beside it, and the Admin entry joins them late.
 * Null until measured; the short placeholder is shown until then, so it is never clipped.
 */
function usePlaceholderFits(input: RefObject<HTMLInputElement | null>, text: string): boolean | null {
  const [fits, setFits] = useState<boolean | null>(null);
  useEffect(() => {
    const el = input.current;
    const ctx = document.createElement('canvas').getContext('2d');
    if (!el || !ctx) return;
    const check = () => {
      const style = getComputedStyle(el);
      ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const edges = ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight'] as const;
      const room = edges.reduce((w, edge) => w - parseFloat(style[edge]), el.getBoundingClientRect().width);
      setFits(Math.ceil(ctx.measureText(text).width) <= room);
    };
    const observer = new ResizeObserver(check);
    observer.observe(el);
    void document.fonts.ready.then(check);
    return () => observer.disconnect();
  }, [input, text]);
  return fits;
}

/** The search field of the top bar; it opens the search screen with the results. */
function HeaderSearch() {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const fits = usePlaceholderFits(input, t.search.placeholder);
  return (
    <Form action="/search" role="search" className="header-search">
      <label className="visually-hidden" htmlFor={id}>
        {t.search.label}
      </label>
      <Search className="icon header-search-icon" aria-hidden="true" />
      <input ref={input} id={id} name="q" type="search" className="header-search-input" placeholder={fits ? t.search.placeholder : t.search.placeholderShort} data-placeholder={fits == null ? undefined : fits ? 'full' : 'short'} autoComplete="off" />
      <button type="submit" className="visually-hidden" tabIndex={-1}>
        {t.search.submit}
      </button>
    </Form>
  );
}

/** "More" on the phone tab bar: Taste, About and, on the narrowest screens, the theme. */
function MoreMenu({ path, more }: { path: string; more: readonly NavLink[] }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLLIElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (!(e instanceof KeyboardEvent)) {
        if (!root.current?.contains(e.target as Node)) setOpen(false);
      } else if (e.key === 'Escape') {
        // Focus inside the panel would be lost when it hides, so it goes back to the button.
        if (root.current?.contains(document.activeElement)) button.current?.focus();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, [open]);
  const current = more.some((l) => path === l.href || path.startsWith(`${l.href}/`));
  return (
    <li
      className="nav-more"
      ref={root}
      // Tabbing out closes the panel; a blur to nothing (a tap on Safari) is left to pointerdown.
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <button type="button" ref={button} className="nav-more-button" aria-expanded={open} aria-controls={panelId} aria-label={t.nav.moreLabel} data-current={current || undefined} onClick={() => setOpen((o) => !o)}>
        <Ellipsis className="icon" aria-hidden="true" />
        <span>{t.nav.more}</span>
      </button>
      <div className="nav-more-panel" id={panelId} hidden={!open}>
        <ul>
          {more.map(({ href, label, Icon }) => (
            <li key={href}>
              <Link href={href} aria-current={path === href ? 'page' : undefined} onClick={() => setOpen(false)}>
                <Icon className="icon" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="nav-more-theme">
          <ThemeControl />
        </div>
      </div>
    </li>
  );
}

/**
 * The masthead: name, search and theme control. The navigation is a top bar on a desktop and a
 * tab bar on a phone, where Taste and About sit under "More". Under 480 px the search is a
 * button to the search screen and the theme control moves under "More".
 */
export function SiteHeader() {
  const path = usePathname();
  const adminAvailable = useAdminAvailable();
  const more: readonly NavLink[] = adminAvailable ? [...MORE, ADMIN_LINK] : MORE;
  return (
    <header className="site-header">
      <div className="masthead">
        <Link href="/" className="wordmark">
          <ReelMark />
          <span className="wordmark-name">{t.app.name}</span>
        </Link>
        <nav className="site-nav" aria-label={t.nav.label}>
          <ul data-admin={adminAvailable || undefined}>
            {[...MAIN, ...more].map(({ href, label, Icon }) => (
              <li key={href} className={more.some((l) => l.href === href) ? 'nav-extra' : undefined}>
                <Link href={href} aria-current={path === href || (href === ADMIN_LINK.href && path.startsWith('/admin/')) ? 'page' : undefined}>
                  <Icon className="icon" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              </li>
            ))}
            <MoreMenu path={path} more={more} />
          </ul>
        </nav>
        <div className="masthead-tools">
          {path !== '/search' && <HeaderSearch />}
          <Link href="/search" className="header-search-button" aria-label={t.search.open} aria-current={path === '/search' ? 'page' : undefined}>
            <Search className="icon" aria-hidden="true" />
          </Link>
          <div className="masthead-theme">
            <ThemeControl />
          </div>
        </div>
      </div>
    </header>
  );
}
