/** The five places of the app, in the order of the bar. */
export type TabId = 'tonight' | 'search' | 'taste' | 'list' | 'you';

export const TAB_HREF: Record<TabId, string> = { tonight: '/', search: '/search', taste: '/onboarding', list: '/list', you: '/you' };

/** The screens inside a tab, besides the tab's own address. */
const INSIDE: Record<string, TabId> = { '/similar': 'search', '/history': 'list', '/stats': 'you', '/about': 'you' };

const TABS = Object.keys(TAB_HREF) as TabId[];

/**
 * The tab an address belongs to, or null for a page outside the five (Admin, an unknown address).
 * The About you form has the address of Taste, but `editing` it is a task of You.
 */
export function tabOf(path: string, editing = false): TabId | null {
  if (editing && path === TAB_HREF.taste) return 'you';
  if (path.startsWith(`${TAB_HREF.you}/`)) return 'you';
  return INSIDE[path] ?? TABS.find((tab) => TAB_HREF[tab] === path) ?? null;
}
