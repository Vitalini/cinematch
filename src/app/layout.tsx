import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { PwaRegister } from '../components/PwaRegister.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';
import { t } from '../i18n/index.ts';
import './globals.css';

export const metadata: Metadata = {
  title: t.meta.title,
  description: t.app.description,
  applicationName: t.app.name,
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }, { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: t.app.name, statusBarStyle: 'black-translucent' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#12100e',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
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
