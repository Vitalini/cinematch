import { sql } from 'drizzle-orm';
import { addDays, LIST_CAP, recentWindow, soonWindow, STEP } from '../data/releases/window.ts';
import { readStep } from '../data/setup-state.ts';
import type { Db } from '../db/client.ts';
import type { ReleaseChannel, ReleaseStatement } from '../db/schema.ts';
import { anyRule, type Suitability } from '../engine/age.ts';
import { suitabilitySql } from './candidates.ts';
import { filmEffective, moodEffective } from './overrides.ts';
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
/** The rows `r` of the last good run that are in a window. */
export const inWindow = (window: ReleaseListWindow, today: string) => {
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
