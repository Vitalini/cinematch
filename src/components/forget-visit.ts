/** What this browser forgets when the year of birth or the profile changes. The caller then loads the page in full (`fresh-page.ts`). */
import { endPages } from './fresh-page.ts';
import { forgetSearches } from './recent-searches.ts';
import { forgetAboutAsked } from './visitor.ts';
import { forgetVisits } from './visits.ts';

/** The last request and the recent searches can name a film that another age rule refuses. The person's own marks stay. */
export function forgetNamedFilms() {
  forgetSearches();
  endPages();
}

/** Another profile, or none: nothing of the one before stays, and a fresh profile is asked About you again. */
export function forgetProfile() {
  forgetVisits();
  forgetAboutAsked();
  forgetNamedFilms();
}
