'use client';

import { Archive, FilePlus2, Gauge, ListTodo, Users, LogOut, ShieldCheck, Table2 } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import { admin } from './admin-client.ts';
import { useCurrentJob } from './hooks.ts';
import { JobBanner } from './JobProgress.tsx';

/** The admin sections in tab order; a new screen adds its entry here. */
export const ADMIN_TABS = [
  { href: '/admin', label: t.admin.tabs.overview, Icon: Gauge },
  { href: '/admin/titles', label: t.admin.tabs.titles, Icon: Table2 },
  { href: '/admin/add', label: t.admin.tabs.add, Icon: FilePlus2 },
  { href: '/admin/jobs', label: t.admin.tabs.jobs, Icon: ListTodo },
  { href: '/admin/profiles', label: t.admin.tabs.profiles, Icon: Users },
  { href: '/admin/backups', label: t.admin.tabs.backups, Icon: Archive },
] as const;

const isCurrent = (path: string, href: string) => (href === '/admin' ? path === href : path === href || path.startsWith(`${href}/`));

/** The frame of every admin screen: the section tabs, the running-job strip and, in token mode, log out. */
export function AdminShell({ mode, children }: { mode: 'local' | 'token'; children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const job = useCurrentJob();
  const logout = async () => {
    await admin.del('/session').catch(() => {});
    router.replace('/admin/login');
    router.refresh();
  };
  return (
    <div className="admin">
      <div className="admin-bar">
        {/* A browser leaves a focused tab that shows in part where it is. */}
        <nav className="admin-tabs" aria-label={t.admin.sections} onFocus={(e) => e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })}>
          <ul>
            {ADMIN_TABS.map(({ href, label, Icon }) => (
              <li key={href}>
                <Link href={href} aria-current={isCurrent(path, href) ? 'page' : undefined}>
                  <Icon className="icon" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {mode === 'token' ? (
          <button type="button" className="button button-ghost button-small" onClick={logout}>
            <LogOut className="icon" aria-hidden="true" />
            {t.admin.logout}
          </button>
        ) : (
          <p className="admin-mode note">
            <ShieldCheck className="icon" aria-hidden="true" />
            {t.admin.localMode}
          </p>
        )}
      </div>
      <JobBanner job={job} />
      {children}
    </div>
  );
}
