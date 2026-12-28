import type { ReactNode } from 'react';
import { FilmImages } from '../../components/FilmImages.tsx';
import { tmdbLogoInPlace } from '../../server/film-images/layer.ts';
import { pageShowsImages } from '../../server/film-images/page.ts';

/** The switches are read while the server runs, so no page can be built ahead. */
export const dynamic = 'force-dynamic';

export default async function PagesLayout({ children }: { children: ReactNode }) {
  return (
    <FilmImages on={await pageShowsImages()} logo={tmdbLogoInPlace()}>
      {children}
    </FilmImages>
  );
}
