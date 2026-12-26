/**
 * The services that show a film, by country, as TMDB sends them. The data comes from JustWatch and
 * is display-only: a screen that names a service also says "JustWatch".
 */

/** Watch data older than this is never shown: services change their films every month. */
export const WATCH_MAX_AGE_DAYS = 30;
/** Enrichment asks again for watch data older than this, so a run in time leaves no gap. */
export const WATCH_REFRESH_DAYS = 25;
/** The time of the oldest watch data that may still show. */
export const oldestWatch = (now: number): Date => new Date(now - WATCH_MAX_AGE_DAYS * 86_400_000);

/** The ISO 3166-1 codes of today, and Kosovo (XK). A request can name no other region. */
// prettier-ignore
export const WATCH_REGIONS: ReadonlySet<string> = new Set((
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ ' +
  'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' '));

/** Service names, by how a service offers the film. */
export interface WatchOffers {
  stream: string[];
  rent: string[];
  buy: string[];
}

/** The offers of one region, with the page of TMDB that shows them. */
export interface RegionWatch extends WatchOffers {
  link: string | null;
}

/** By region code. A region without a service has no entry; `{}` is a film without any service. */
export type WatchByRegion = Record<string, RegionWatch>;

const MAX_NAME = 80;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The names of the services in the lists, each once, in the order TMDB gives. */
function names(...lists: unknown[]): string[] {
  const all = lists.flatMap((list): unknown[] => (Array.isArray(list) ? list : [])).map((p) => (isObject(p) && typeof p.provider_name === 'string' ? p.provider_name.trim() : ''));
  return [...new Set(all.filter((name) => name && name.length <= MAX_NAME))];
}

/** The link as TMDB sends it, or null when it is no film page of TMDB. */
function tmdbLink(v: unknown): string | null {
  return typeof v === 'string' && /^https:\/\/www\.themoviedb\.org\/movie\/[\w/?=&%.-]+$/.test(v) ? v : null;
}

/**
 * The part `watch/providers` of a TMDB movie, or null when the answer has none: then nothing is
 * known, and a screen must not say that no service has the film. A free service and one with
 * advertisements also stream the film.
 */
export function parseWatch(v: unknown): WatchByRegion | null {
  if (!isObject(v) || !isObject(v.results)) return null;
  const regions: WatchByRegion = {};
  for (const [code, offers] of Object.entries(v.results)) {
    if (!WATCH_REGIONS.has(code) || !isObject(offers)) continue;
    const region = { link: tmdbLink(offers.link), stream: names(offers.flatrate, offers.free, offers.ads), rent: names(offers.rent), buy: names(offers.buy) };
    if (region.stream.length + region.rent.length + region.buy.length > 0) regions[code] = region;
  }
  return regions;
}
