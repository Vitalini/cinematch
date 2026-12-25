import type { ReleaseListWindow } from '../server/release-list.ts';
import type { ReleaseCompany } from '../server/releases.ts';

/** The address of a release list. `company` is only a company the person chose; the server presets it otherwise. */
export function releasesHref(view: ReleaseListWindow, company?: ReleaseCompany): string {
  const query = String(new URLSearchParams({ ...(view === 'soon' && { view }), ...(company && { company }) }));
  return `/new-releases${query && `?${query}`}`;
}
