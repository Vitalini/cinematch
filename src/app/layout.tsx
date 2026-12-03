import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/newsreader/opsz-italic.css';
import '@fontsource-variable/inter/index.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { PwaRegister } from '../components/PwaRegister.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';
import { VISITOR_SCRIPT } from '../components/visitor.ts';
import { t } from '../i18n/index.ts';
import './globals.css';
import { THEME_BG, THEME_SCRIPT } from './theme.ts';

/**
 * Starts the Latin faces of both families (keep in step with --font-sans and --font-display in
 * tokens.css) as soon as the stylesheet is in. Otherwise the browser asks for them only at the
 * first layout, paints the fallback font first and swaps, which moves centred and right-aligned
 * text such as the first-visit buttons. A failed download only leaves the fallback font in place.
 */
const FONT_SCRIPT = `try{['Inter Variable','Newsreader Variable'].forEach(function(f){document.fonts.load('1em "'+f+'"').catch(function(){})})}catch(e){}`;

export const metadata: Metadata = {
  title: t.meta.title,
  description: t.app.description,
  applicationName: t.app.name,
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }, { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: t.app.name, statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: THEME_BG.light },
    { media: '(prefers-color-scheme: dark)', color: THEME_BG.dark },
  ],
  colorScheme: 'light dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The head script sets data-theme before hydration, so React must not flag the difference.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: FONT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: VISITOR_SCRIPT }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          {t.app.skipToContent}
        </a>
        <div className="shell">
          <SiteHeader />
          <main id="main" tabIndex={-1}>
            {children}
          </main>
        </div>
        <PwaRegister />
      </body>
    </html>
  );
}
