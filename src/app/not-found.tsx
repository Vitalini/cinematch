import type { Metadata } from 'next';
import Link from 'next/link';
import { Theatre } from '../components/Theatre.tsx';
import { t } from '../i18n/index.ts';

export const metadata: Metadata = { title: t.notFound.pageTitle };

export default function NotFound() {
  return (
    <section className="hero not-found" aria-labelledby="not-found-title">
      <Theatre strip />
      <h1 className="page-title" id="not-found-title">
        {t.notFound.title}
      </h1>
      <p className="lead">{t.notFound.lead}</p>
      <p className="lead">
        <Link className="link-button" href="/">
          {t.notFound.home}
        </Link>
      </p>
    </section>
  );
}
