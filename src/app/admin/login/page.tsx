import { notFound, redirect } from 'next/navigation';
import { AdminLogin } from '../../../components/admin/AdminLogin.tsx';
import { pageAccess } from '../../../server/admin/page-access.ts';

export default async function AdminLoginPage() {
  const access = await pageAccess();
  if (access.mode === 'off') notFound();
  if (access.allowed) redirect('/admin');
  return <AdminLogin />;
}
