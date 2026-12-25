/**
 * What this browser forgets when it may no longer show what it showed: the server decides anew on
 * every request, but the screens keep things between requests. Other open tabs keep only what is on
 * their screen, until they leave it.
 */
import { forgetSearches } from './recent-searches.ts';
import { forget } from './session-picks.ts';
import { forgetLastRequest, forgetRequest } from './tonight-session.ts';
import { forgetAboutAsked } from './visitor.ts';
import { forgetVisits } from './visits.ts';

/** The router keeps the pages already shown for Back; a refresh drops them. */
type Router = { refresh(): void };

/** The last request and the recent searches can name a film that another age rule refuses. The person's own marks stay. */
export function forgetNamedFilms() {
  forgetLastRequest();
  forgetSearches();
}

/** Another year of birth. */
export function forgetForNewYear(router: Router) {
  forgetNamedFilms();
  router.refresh();
}

/** Another profile, or none: nothing of the one before stays, and a fresh profile is asked About you again. */
export function forgetProfile(router: Router) {
  forgetRequest();
  forgetSearches();
  forget();
  forgetVisits();
  forgetAboutAsked();
  router.refresh();
}
