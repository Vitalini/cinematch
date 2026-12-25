import type { ReleaseStatement } from '../../db/schema.ts';
import type { ReleaseWindow } from '../../engine/types.ts';
import type { WikidataClient } from '../wikidata/client.ts';
import { filmGenres, type GenreBucket } from '../wikidata/genres.ts';
import { checkedClosure, chunks } from '../wikidata/ingest.ts';
import { byQid, datedFilmsQuery, parseReleaseFacts, releaseFactsQuery, type ReleaseDate, type ReleaseFacts } from '../wikidata/queries.ts';
import type { FirstSection, WikipediaClient } from '../wikipedia/client.ts';
import { parseInfobox, type Infobox, type SourceDate } from './infobox.ts';
import { channelsOf, P437_CHANNELS, releaseOf, type Release } from './merge.ts';
import { recentWindow, soonWindow } from './window.ts';

/** Items per facts query; each has about 20 rows, and the server cuts a query at 60 seconds. */
const FACTS_BATCH = 150;

/** One film whose first reported release lies in one of the two windows. */
export type Candidate = Release &
  ReturnType<typeof channelsOf> & {
    id: string;
    title: string;
    /** The English Wikipedia article name. */
    article: string;
    genreBuckets: GenreBucket[];
    runtimeMin: number | null;
    tmdbId: number | null;
  };

export interface Candidates {
  films: Candidate[];
  counts: {
    /** Films with a release day in "New releases" and in "Coming soon". */
    recent: number;
    soon: number;
    /** Films that each source alone dates in one of the windows. */
    dated: Record<ReleaseStatement['source'], number>;
    /** Infoboxes with a release field, and how many of them give a day, a month or a year. */
    releaseFields: number;
    readableFields: number;
  };
  /** Release fields that were not read, or not fully, by article. */
  unread: Array<{ article: string; form: string }>;
}

export interface CandidateSources {
  /** The day of the lists, `YYYY-MM-DD`. */
  day: string;
  wikipedia: WikipediaClient;
  wikidata: WikidataClient;
  log?: (line: string) => void;
  /** Runs between requests; a throw stops the run there. */
  between?: () => Promise<void>;
}

const inWindow = (day: string, { from, to }: ReleaseWindow) => day >= from && day <= to;

/** A Wikidata date as a source date. Only a place with an ISO code is a country; a city or a festival is an event. */
const wikidataDate = ({ date, place, iso, channel }: ReleaseDate): SourceDate => {
  const known = channel ? P437_CHANNELS[channel] : undefined;
  return { date, country: iso, placeKind: iso ? 'country' : place ? 'event' : 'none', channel: known ?? null, evidence: known ? channel : null };
};

const titleOf = (article: string) => article.replace(/ \([^()]*\bfilm\)$/, '');

/** An article with the item of its film and its infobox, without the text: there are about 2,600. */
interface Article extends Pick<FirstSection, 'title' | 'revid'> {
  qid: string;
  infobox: Infobox | null;
}

/**
 * Every film whose first reported release lies in "New releases" or "Coming soon" on `day`, with the
 * statements behind its day and its channels. It writes nothing. A failed or incomplete answer throws.
 */
export async function releaseCandidates({ day, wikipedia, wikidata, log = () => {}, between = async () => {} }: CandidateSources): Promise<Candidates> {
  const recent = recentWindow(day);
  const soon = soonWindow(day);
  const listed = (release: Release | null): release is Release => release !== null && inWindow(release.releaseDate, { from: recent.from, to: soon.to });
  // The day is a part of every query, and so of its cache key: another day asks again.
  const forDay: WikidataClient = { stats: wikidata.stats, query: (q) => wikidata.query(`# release day ${day}\n${q}`) };

  const closure = await checkedClosure(forDay);
  const dated = new Map((await forDay.query(datedFilmsQuery(recent.from, soon.to))).map((r) => [r.film!, r.title!]));
  await between();
  const titles = new Set(dated.values());
  for (const category of ['Upcoming films', ...new Set([recent.from, day, soon.to].map((d) => `${d.slice(0, 4)} films`))]) {
    for (const title of await wikipedia.categoryMembers(category, day)) titles.add(title);
    await between();
  }
  log(`releases: ${titles.size} articles to read, ${dated.size} films dated in the windows by Wikidata`);

  const articles = new Map<string, Article>();
  const counts: Candidates['counts'] = { recent: 0, soon: 0, dated: { infobox: 0, wikidata: 0 }, releaseFields: 0, readableFields: 0 };
  const unread: Candidates['unread'] = [];
  for (const batch of chunks([...titles], 50)) {
    for (const { title, qid, revid, wikitext } of await wikipedia.firstSections(batch, day)) {
      if (!qid || articles.has(qid)) continue;
      const infobox = parseInfobox(wikitext);
      articles.set(qid, { title, qid, revid, infobox });
      if (!infobox?.hasRelease) continue;
      counts.releaseFields++;
      if (infobox.dates.length > 0) counts.readableFields++;
      for (const form of infobox.unread) unread.push({ article: title, form });
    }
    await between();
  }
  log(`releases: ${counts.readableFields} of ${counts.releaseFields} release fields give a date, ${unread.length} not fully read`);
  for (const { article, form } of unread) log(`releases: not read in "${article}": ${form}`);

  const byInfobox = (a: Article) => releaseOf({ infobox: a.infobox?.dates ?? [], infoboxRevision: a.revid, wikidata: [], wikidataRevision: null }, day);
  // Any other film has its first day outside the windows whatever Wikidata adds: a day of it in the windows makes the film `dated`.
  const wanted = [...articles.values()].filter((a) => dated.has(a.qid) || listed(byInfobox(a))).sort((a, b) => byQid(a.qid, b.qid));
  const facts = new Map<string, ReleaseFacts>();
  for (const batch of chunks(wanted, FACTS_BATCH)) {
    for (const [id, f] of parseReleaseFacts(await forDay.query(releaseFactsQuery(batch.map((a) => a.qid))))) facts.set(id, f);
    await between();
  }

  const found = wanted.flatMap((article) => {
    const own = facts.get(article.qid);
    if (!own?.isFilm) return [];
    const wikidataDates = own.dates.map(wikidataDate);
    const sources = { infobox: article.infobox?.dates ?? [], infoboxRevision: article.revid, wikidata: wikidataDates, wikidataRevision: own.revision };
    const release = releaseOf(sources, day);
    return listed(release) ? [{ article, own, sources, release }] : [];
  });
  const categories = await wikipedia.categoriesOf(found.map((f) => f.article.title), day);

  const films = found.map(({ article, own, sources, release }): Candidate => {
    counts[release.releaseDate <= day ? 'recent' : 'soon']++;
    if (listed(byInfobox(article))) counts.dated.infobox++;
    if (listed(releaseOf({ ...sources, infobox: [] }, day))) counts.dated.wikidata++;
    return {
      id: article.qid,
      title: own.label ?? titleOf(article.title),
      article: article.title,
      ...release,
      ...channelsOf({ ...sources, releaseDate: release.releaseDate, gross: article.infobox?.gross ?? null, categories: categories.get(article.title) ?? [] }, day),
      genreBuckets: filmGenres(own.genreQids, closure, own.animated).genreBuckets,
      runtimeMin: own.runtimeMin ?? article.infobox?.runtimeMin ?? null,
      tmdbId: own.tmdbId,
    };
  });
  log(`releases: ${counts.recent} films came out, ${counts.soon} come next; the infobox dates ${counts.dated.infobox} of them, Wikidata ${counts.dated.wikidata}`);
  return { films, counts, unread };
}
