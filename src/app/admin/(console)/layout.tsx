import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AdminShell } from '../../../components/admin/AdminShell.tsx';
import { pageAccess } from '../../../server/admin/page-access.ts';

/** The guard of every admin screen: off answers 404, token mode without a valid cookie goes to the login. */
export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const access = await pageAccess();
  if (access.mode === 'off') notFound();
  if (!access.allowed) redirect('/admin/login');
  return <AdminShell mode={access.mode}>{children}</AdminShell>;
}
