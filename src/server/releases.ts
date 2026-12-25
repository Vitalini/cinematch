import { sql } from 'drizzle-orm';
import { LIST_CAP, STEP } from '../data/releases/refresh.ts';
import { addDays, recentWindow, soonWindow } from '../data/releases/window.ts';
import { readStep } from '../data/setup-state.ts';
import type { Db } from '../db/client.ts';
import type { ReleaseChannel, ReleaseStatement } from '../db/schema.ts';
import { COMPANIES, requestCompany } from '../engine/about.ts';
import { anyRule, minorRule, type Suitability } from '../engine/age.ts';
import { recommend } from '../engine/recommend.ts';
import type { Company, RecommendProfile } from '../engine/types.ts';
import { suitabilitySql } from './candidates.ts';
import { filmViews, type FilmView } from './films.ts';
import { filmEffective, moodEffective } from './overrides.ts';
import { titleStates } from './reactions.ts';
import { cardLines, type TitleMark } from './reason-line.ts';
import { renderReasons } from './reason-templates.ts';
import { reasonFilms } from './recommend-core.ts';
import { engineProfile } from './recommend-service.ts';
import { requestDay } from './request-day.ts';
import type { Runtime } from './runtime.ts';
import { wikipediaUrl } from './wikipedia-url.ts';

/** `now`: first reported release in the last 56 days. `soon`: in the next 90 days. Neither says that a cinema shows a film today. */
export const RELEASE_WINDOWS = ['now', 'soon'] as const;
export type ReleaseListWindow = (typeof RELEASE_WINDOWS)[number];

/** Data older than this many days makes a list stale. */
const STALE_AFTER_DAYS = 2;

export interface ReleaseItem {
  id: string;
  title: string;
  /** The first reported public release, `YYYY-MM-DD`. */
  releaseDate: string;
  country: string | null;
  /** Every release day a source states. One in the future can carry a channel that is not in `channels` yet. */
  releases: ReleaseStatement[];
  /** The channels a source confirms; empty when none is stated. */
  channels: ReleaseChannel[];
  /** A source confirms that the film ran in cinemas somewhere. False also when no channel is stated. */
  cinemaRelease: boolean;
  genres: string[];
  runtimeMin: number | null;
  articleUrl: string;
  /** Article views in 7 complete days; null without a count. */
  views7d: number | null;
  /** The higher of the tag age and the rating age; null when the film has no age tag. */
  minAge: number | null;
  inCatalogue: boolean;
  /** When the film joined "New releases"; null before that. */
  listedAt: string | null;
}

export interface ReleaseList {
  window: ReleaseListWindow;
  /** The day of the last good refresh; null when the lists were never filled. */
  asOf: string | null;
  viewsThrough: string | null;
  stale: boolean;
  items: ReleaseItem[];
}

type ReleaseRow = Omit<ReleaseItem, 'articleUrl' | 'cinemaRelease'> & { article: string };

/** Only the rows of the last good run `r`: a film it did not see again is not listed. */
const LAST_RUN = sql`r.refreshed_at = (select max(refreshed_at) from new_release)`;
const inWindow = (window: ReleaseListWindow, today: string) => {
  const { from, to } = window === 'now' ? recentWindow(today) : soonWindow(today);
  return sql`${LAST_RUN} and r.release_date between ${from}::date and ${to}::date`;
};

/**
 * The 100 most viewed films of a window that pass `rule`: "now" by views, "soon" by date. The age
 * rule comes before the cap and the order. Under any rule a film needs a catalogue entry and both
 * age tags, in every lane, and "soon" holds nothing. Films hidden in the admin are left out.
 */
export async function releaseList(db: Db, { window, today, rule }: { window: ReleaseListWindow; today: string; rule: Suitability }): Promise<ReleaseList> {
  const step = await readStep(db, STEP);
  const { day: asOf = null, views_through: viewsThrough = null } = (step?.counts ?? {}) as { day?: string; views_through?: string };
  const list = { window, asOf, viewsThrough, stale: asOf != null && asOf < addDays(today, -STALE_AFTER_DAYS) };
  const ruled = anyRule(rule);
  if (ruled && window === 'soon') return { ...list, items: [] };

  // `suitabilitySql` asks for the tags in the fresh lane only, so both are asked for here.
  const suitable = ruled ? sql`f.id is not null and m.family is not null and m.tag_min_age is not null and ${suitabilitySql(rule)}` : sql`true`;
  const { rows } = await db.execute<ReleaseRow>(sql`
    select r.id, coalesce(f.title, r.title) as title, r.article, r.release_date::text as "releaseDate", r.release_country as country, r.releases, r.channels,
      case when cardinality(f.genre_buckets) > 0 then f.genre_buckets else r.genre_buckets end as genres, coalesce(f.runtime_min, r.runtime_min) as "runtimeMin",
      r.views_7d as "views7d", case when m.tag_min_age is not null then greatest(m.tag_min_age, f.min_age) end as "minAge", f.id is not null as "inCatalogue",
      to_char(r.first_listed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "listedAt"
    from new_release r left join ${filmEffective} f on f.id = r.id left join ${moodEffective} m on m.film_id = f.id
    where ${inWindow(window, today)} and f.hidden is not true and ${suitable}
    order by r.views_7d desc nulls last, substring(r.id from 2)::bigint
    limit ${LIST_CAP}`);
  const items = rows.map(({ article, listedAt, ...row }): ReleaseItem => ({
    ...row,
    cinemaRelease: row.channels.includes('cinema'),
    articleUrl: wikipediaUrl(article),
    // A film that came out after the last refresh joined the list on its release day.
    listedAt: listedAt ?? (window === 'now' && asOf != null && row.releaseDate > asOf ? `${row.releaseDate}T00:00:00.000Z` : null),
  }));
  if (window === 'soon') items.sort((a, b) => (a.releaseDate < b.releaseDate ? -1 : a.releaseDate > b.releaseDate ? 1 : 0));
  return { ...list, items };
}

/** The companies of the picks, and `any`: no With-kids rule, whatever the "About you" answers preset. */
export const RELEASE_COMPANIES = [...COMPANIES, 'any'] as const;
export type ReleaseCompany = (typeof RELEASE_COMPANIES)[number];
export const RELEASE_ORDERS = ['views', 'taste'] as const;
export type ReleaseOrder = (typeof RELEASE_ORDERS)[number];

export interface ProfileReleaseItem extends ReleaseItem {
  /** The card of a catalogue film; null for any other film, which shows the facts of the item. */
  film: FilmView | null;
  onList: boolean;
  /** Only on a film that `order=taste` compared: the line of its card, as on a pick. */
  why?: string;
  whyTitle?: TitleMark;
  reasons?: string[];
}

export interface ProfileReleaseList extends Omit<ReleaseList, 'items'> {
  /** The company the list is for: the one the request names, else the one the "About you" answers preset. */
  company: ReleaseCompany;
  order: ReleaseOrder;
  items: ProfileReleaseItem[];
  /** With `order=taste`: how many films, from the first one on, are in the order of taste. The rest follow by views. */
  compared?: number;
  /** Why there are no items: no refresh yet, data so old that no film is left, or no film that fits the profile. */
  empty?: 'never-filled' | 'stale' | 'no-match';
}

type TasteLine = Pick<ProfileReleaseItem, 'why' | 'whyTitle' | 'reasons'>;

/** The catalogue films in the order of the engine, each with its lines. Nothing is logged. */
async function byTaste(rt: Runtime, profile: RecommendProfile, company: Company, today: string, films: ReadonlyMap<string, FilmView>): Promise<Map<string, TasteLine>> {
  const onlyIds = [...films.keys()];
  if (onlyIds.length === 0) return new Map();
  const request = { company, onlyIds, includeDocumentaries: true, k: onlyIds.length };
  const { items } = await recommend({ request, profile, catalogVersion: rt.catalogVersion, today }, { source: rt.source });
  const named = new Map((await filmViews(rt.db, reasonFilms(items), today)).map((v) => [v.id, v.title]));
  const ctx = { title: (id: string) => named.get(id) ?? id, modifiers: [], asked: {} };
  const lines = cardLines(items.map((i) => ({ film: films.get(i.filmId)!, facts: i.reasons })), ctx);
  return new Map(
    items.map((item, n) => {
      const { why, title: whyTitle } = lines[n]!;
      return [item.filmId, { why, ...(whyTitle && { whyTitle }), reasons: renderReasons(item.reasons, ctx, why) }];
    }),
  );
}

/**
 * A release list for one profile. Its age rule and its With-kids choice (named, else preset by the
 * "About you" answers) act before the cap; then the films it has seen or hidden and those of a
 * never genre are left out.
 */
export async function profileReleaseList(rt: Runtime, profileId: string, asked: { window: ReleaseListWindow; company?: ReleaseCompany; order: ReleaseOrder }): Promise<ProfileReleaseList> {
  const today = requestDay();
  const { window, order } = asked;
  const profile = await engineProfile(rt, profileId);
  const { viewer, stated } = profile;
  // For the engine `any` is a named solo: it sets the answers about company aside.
  const company = asked.company === 'any' ? 'solo' : requestCompany({ company: asked.company }, stated);
  const list = await releaseList(rt.db, { window, today, rule: { ...minorRule(viewer), kids: company === 'kids' } });

  const never = new Set(stated?.neverGenres);
  const kept = list.items.filter((i) => !profile.excludeIds.has(i.id) && !profile.likedIds.has(i.id) && !i.genres.some((g) => never.has(g)));
  const ids = kept.filter((i) => i.inCatalogue).map((i) => i.id);
  const films = new Map((await filmViews(rt.db, ids, today)).map((v) => [v.id, v]));
  const states = await titleStates(rt.db, profileId, ids);
  const taste = order === 'taste' ? await byTaste(rt, profile, company, today, films) : null;

  const items = kept.map((i): ProfileReleaseItem => ({ ...i, film: films.get(i.id) ?? null, onList: states.get(i.id)?.onList ?? false, ...taste?.get(i.id) }));
  if (taste) {
    const place = new Map([...taste.keys()].map((id, n) => [id, n]));
    items.sort((a, b) => (place.get(a.id) ?? place.size) - (place.get(b.id) ?? place.size));
  }
  return {
    ...list,
    company: asked.company ?? company,
    order,
    items,
    ...(taste && { compared: taste.size }),
    ...(items.length === 0 && { empty: await whyEmpty(rt.db, list, today) }),
  };
}

async function whyEmpty(db: Db, { window, asOf, stale }: ReleaseList, today: string): Promise<NonNullable<ProfileReleaseList['empty']>> {
  if (asOf == null) return 'never-filled';
  if (!stale) return 'no-match';
  const { rows } = await db.execute(sql`select 1 from new_release r where ${inWindow(window, today)} limit 1`);
  return rows.length ? 'no-match' : 'stale';
}
