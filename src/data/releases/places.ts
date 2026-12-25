/** What the place of a release day is: a country, a platform, no single place ("Worldwide"), or anything else (a festival, a city, a venue). */
export type Place = { kind: 'country'; country: string } | { kind: 'platform' } | { kind: 'none' } | { kind: 'event' };

const key = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘]/g, "'")
    .replace(/&/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^the /, '');

/** Names that articles use and the runtime's region names do not have. "Korea" and "America" stay out: they name no one country. */
const COUNTRY_ALIASES: Record<string, string> = {
  uk: 'GB',
  'u.k.': 'GB',
  'great britain': 'GB',
  us: 'US',
  usa: 'US',
  'u.s.': 'US',
  'u.s.a.': 'US',
  'united states of america': 'US',
  'czech republic': 'CZ',
  czechia: 'CZ',
  turkey: 'TR',
  turkiye: 'TR',
  'hong kong': 'HK',
  macau: 'MO',
  macao: 'MO',
  'mainland china': 'CN',
  uae: 'AE',
  myanmar: 'MM',
  burma: 'MM',
  'ivory coast': 'CI',
  'republic of ireland': 'IE',
};

/** Region codes that are no country. */
const NOT_A_COUNTRY = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ']);

function countryCodes(): Map<string, string> {
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const out = new Map<string, string>();
  for (const code of letters.flatMap((a) => letters.map((b) => a + b))) {
    // An old code ("DD", "UK") has a current one with the same or a newer name.
    if (NOT_A_COUNTRY.has(code) || new Intl.Locale(`und-${code}`).region !== code) continue;
    const name = names.of(code);
    if (name) out.set(key(name), code);
  }
  for (const [name, code] of Object.entries(COUNTRY_ALIASES)) out.set(name, code);
  return out;
}

let codes: Map<string, string> | undefined;
/** The kind of release after a country: "United States (limited)". */
const RELEASE_KIND = /[\s,(]+(limited|wide|theatrical)( release)?\s*\)?$/i;
/** The code of a present country by one of its English names. */
export const countryCode = (name: string): string | undefined => (codes ??= countryCodes()).get(key(name));
const countryOf = (name: string): string | undefined => countryCode(name.replace(RELEASE_KIND, ''));

/** What articles write in the slot of the place for a public release, without a country. */
const PUBLIC = /^((limited|wide|theatrical|worldwide|international|global)( release)?|theat(er|re)s|north america)$/;

const PLATFORM = /^(netflix|(amazon )?prime video|apple tv\+?|disney\+|hulu|peacock|paramount\+|hbo max)$/;

/**
 * The places that one slot names. Two countries in one slot are split; a slot with any other part
 * stays whole, so "New York and Los Angeles" is one event and no unknown place is lost.
 */
export function placesOf(text: string): Place[] {
  // No list of countries is this long, and the patterns below are slow on a very long run of spaces.
  if (text.length > 1000) return [{ kind: 'event' }];
  const whole = countryOf(text);
  if (whole) return [{ kind: 'country', country: whole }];
  const countries = text.split(/\s+and\s+|[/&,\n]/i).filter((part) => part.trim() !== '').map(countryOf);
  if (countries.length > 0 && countries.every((c) => c !== undefined)) return [...new Set(countries)].map((country) => ({ kind: 'country', country }));
  return [{ kind: PLATFORM.test(key(text)) ? 'platform' : PUBLIC.test(key(text)) ? 'none' : 'event' }];
}
