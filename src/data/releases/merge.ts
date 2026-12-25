import type { ChannelEvidence, ReleaseChannel, ReleaseStatement } from '../../db/schema.ts';
import { freshWindow } from '../../engine/fresh.ts';
import type { SourceDate } from './infobox.ts';

/** The items of "distribution format" (P437) that name a channel. */
export const P437_CHANNELS: Readonly<Record<string, ReleaseChannel>> = {
  Q47544021: 'cinema', // theatrical release
  Q3491297: 'cinema', // limited release
  Q220499: 'streaming', // streaming media
  Q723685: 'streaming', // video on demand
};

/** What the sources state about one film. */
export interface FilmSources {
  infobox: readonly SourceDate[];
  infoboxRevision: number | null;
  gross: string | null;
  wikidata: readonly SourceDate[];
  wikidataRevision: number | null;
  /** Names of the article's categories, without the prefix. */
  categories: readonly string[];
}

export interface Release {
  releaseDate: string;
  releaseCountry: string | null;
  releases: ReleaseStatement[];
}

const isDay = (date: string) => date.length === 10;
/** The last moment that a date can mean, for a comparison as text: a month or a year lasts to its end. */
const lastDay = (date: string) => date + '-12-31'.slice(date.length - 4);

/** The days that count as the public release. */
function countingDays(releases: readonly ReleaseStatement[]): ReleaseStatement[] {
  const fromInfobox = new Set(releases.filter((r) => r.source === 'infobox').map((r) => r.country));
  const open = releases.filter((r) => (r.placeKind === 'country' ? r.source === 'infobox' || !fromInfobox.has(r.country) : r.placeKind === 'none' && r.source === 'infobox'));
  return open.length > 0 ? open : releases.filter((r) => r.placeKind === 'platform');
}

/**
 * The first reported public release and every day behind it; null when no day counts, or when a date
 * lies before the 24 months, which makes the film a re-release.
 */
export function releaseOf(film: Pick<FilmSources, 'infobox' | 'infoboxRevision' | 'wikidata' | 'wikidataRevision'>, today: string): Release | null {
  const { from } = freshWindow(today);
  if ([...film.infobox, ...film.wikidata].some((d) => lastDay(d.date) < from)) return null;
  const statements = (dates: readonly SourceDate[], source: ReleaseStatement['source'], revision: number | null): ReleaseStatement[] =>
    dates.filter((d) => isDay(d.date)).map(({ date, country, placeKind, channel }) => ({ day: date, country, placeKind, channel, source, revision }));
  const releases = [...statements(film.infobox, 'infobox', film.infoboxRevision), ...statements(film.wikidata, 'wikidata', film.wikidataRevision)].sort((a, b) => a.day.localeCompare(b.day));
  const counting = countingDays(releases);
  const first = counting[0];
  if (!first) return null;
  // Of two statements of the same day, the one with a country says more.
  const { country } = counting.find((r) => r.day === first.day && r.country) ?? first;
  return { releaseDate: first.day, releaseCountry: country, releases };
}

/** Categories that state a channel. */
const CATEGORY_CHANNELS: ReadonlyArray<[ReleaseChannel, RegExp]> = [
  ['streaming', /\b(streaming (television )?films|(Netflix|Prime Video|Apple TV\+?|Disney\+|Hulu|Peacock|Paramount\+|HBO Max|Max) original films)\b/i],
  ['tv', /\btelevision films\b/i],
  ['video', /\bdirect-to-video\b.*\bfilms\b/i],
];

/** The channels that a source states, with the statements. A country, a distributor or the text of the article is no evidence. */
export function channelsOf(film: Omit<FilmSources, 'infoboxRevision' | 'wikidataRevision'> & Pick<Release, 'releaseDate'>, today: string): { channels: ReleaseChannel[]; channelEvidence: ChannelEvidence } {
  const channelEvidence: ChannelEvidence = {};
  const add = (channel: ReleaseChannel, kind: 'p437' | 'gross' | 'platform' | 'category', value: string) => {
    const list = (channelEvidence[channel] ??= []);
    if (!list.some((e) => e.kind === kind && e.value === value)) list.push({ kind, value });
  };
  // A dated statement says nothing about the present before its own day; until then it stands only in `releases`.
  const begun = (d: SourceDate) => lastDay(d.date) <= today;
  for (const d of film.wikidata) if (d.channel && begun(d)) add(d.channel, 'p437', d.evidence!);
  // Money taken before the first release day is not from a public run: a wrong entry, or an event.
  if (film.gross && film.releaseDate <= today) add('cinema', 'gross', film.gross);
  for (const d of film.infobox) if (d.channel && begun(d)) add(d.channel, 'platform', d.evidence!);
  for (const category of film.categories) {
    // "Films based on television films" says nothing about the film itself.
    const kind = category.split(/ (?:about|adapted|based|of|set) /i)[0]!;
    for (const [channel, pattern] of CATEGORY_CHANNELS) if (pattern.test(kind)) add(channel, 'category', category);
  }
  const channels = (['cinema', 'streaming', 'tv', 'video'] as const).filter((c) => channelEvidence[c]);
  return { channels, channelEvidence };
}
