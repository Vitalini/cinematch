/** The five places of the app, in the order of the bar. */
export type TabId = 'tonight' | 'taste' | 'list' | 'search' | 'you';

export const TAB_HREF: Record<TabId, string> = { tonight: '/', taste: '/onboarding', list: '/list', search: '/search', you: '/you' };

/** The screens inside a tab, besides the tab's own address. */
const INSIDE: Record<string, TabId> = { '/stats': 'you', '/about': 'you', '/new-releases': 'tonight' };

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
