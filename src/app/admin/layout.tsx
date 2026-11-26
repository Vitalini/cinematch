import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { t } from '../../i18n/index.ts';

// Every admin page reads the request (peer, host, cookie); none is prerendered.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: t.meta.adminTitle, robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
