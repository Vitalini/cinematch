'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { FilmImagesProvider, imageStarts, TmdbLogoProvider } from './film-image.ts';

/** The pages with no film picture: they need no credit. */
const NO_PICTURES = ['/you', '/you/data', '/stats'];

/**
 * The state of the film images for the pages, known before the first paint. With them on, each page
 * that shows film pictures ends with the TMDB credit, whatever images it has at that moment.
 * `logo` says that the server has the TMDB logo; the images are never on without it, but the rating of a film can show.
 */
export function FilmImages({ on, logo, children }: { on: boolean; logo: boolean; children: ReactNode }) {
  const path = usePathname();
  useEffect(() => {
    if (!on) return;
    imageStarts.newPage();
    // A new page starts at the top, and that is no act of the person.
    const scrolled = () => scrollY > 0 && imageStarts.act();
    addEventListener('scroll', scrolled, { passive: true });
    addEventListener('pointerdown', imageStarts.act, { passive: true });
    addEventListener('keydown', imageStarts.act);
    return () => {
      removeEventListener('scroll', scrolled);
      removeEventListener('pointerdown', imageStarts.act);
      removeEventListener('keydown', imageStarts.act);
    };
  }, [on, path]);
  if (!on) return <TmdbLogoProvider value={logo}>{children}</TmdbLogoProvider>;
  const credited = !NO_PICTURES.includes(path);
  return (
    <FilmImagesProvider value={true}>
      <TmdbLogoProvider value={logo}>
        <div className={credited ? 'credited-page' : undefined}>{children}</div>
      </TmdbLogoProvider>
      {credited && <FilmCredit />}
    </FilmImagesProvider>
  );
}

function FilmCredit() {
  return (
    <footer className="film-credit" data-testid="film-credit">
      <span className="film-credit-logo">
        <img src="/tmdb-logo.svg" alt={t.images.logoAlt} />
      </span>
      <Link href="/about">{t.images.credit}</Link>
      <p>{t.about.tmdb}</p>
    </footer>
  );
}
