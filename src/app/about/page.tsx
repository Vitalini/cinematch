import type { Metadata } from 'next';
import { AboutContent } from '../../components/AboutContent.tsx';
import { t } from '../../i18n/index.ts';
import { tmdbLogoInPlace } from '../../server/film-images/layer.ts';
import { pageShowsImages } from '../../server/film-images/page.ts';
import { tmdbShown } from '../../server/films.ts';
import { getRuntime } from '../../server/runtime.ts';

export const metadata: Metadata = { title: t.meta.aboutTitle };
export const dynamic = 'force-dynamic';

export default async function AboutPage() {
  return <AboutContent showTmdb={await tmdbShown((await getRuntime()).db)} showLogo={tmdbLogoInPlace()} showImages={await pageShowsImages()} />;
}
