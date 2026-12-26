/** The names of streaming services that a request can hold, as the source of a regular expression. They set no limit: the app only says so. */
export const SERVICE_WORDS = String.raw`(?:on\s+)?(?:netflix|hulu|prime\s+video|disney\s?(?:\+|plus)|hbo(?:\s+max)?|apple\s+tv(?:\+)?|paramount(?:\+|\s+plus)|mubi)|on\s+peacock`;

const SERVICE_RE = new RegExp(`^(?:${SERVICE_WORDS})$`, 'iu');

/** Whether a phrase the request left out names a service. */
export const namesService = (phrase: string): boolean => SERVICE_RE.test(phrase);
