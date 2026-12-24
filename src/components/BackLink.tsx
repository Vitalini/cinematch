import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { t } from '../i18n/index.ts';
import { TAB_HREF, type TabId } from './tabs.ts';

/** The way back at the top of a screen inside a tab: a chevron and the name of the tab. */
export function BackLink({ to }: { to: TabId }) {
  return (
    <Link className="back-link" href={TAB_HREF[to]} data-testid="back-link">
      <ChevronLeft className="icon" aria-hidden="true" />
      {t.nav[to]}
    </Link>
  );
}
