import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { COMPANIES, neverOk, requestCompany } from '../engine/about.ts';
import { minorRule } from '../engine/age.ts';
import { recommend } from '../engine/recommend.ts';
import type { Company, RecommendProfile } from '../engine/types.ts';
import { textArray, withoutNeverSql } from './candidates.ts';
import { filmViews, type FilmView } from './films.ts';
import { titleStates } from './reactions.ts';
import { admittedFor } from './lookup-rule.ts';
import { cardLines, type TitleMark } from './reason-line.ts';
import { renderReasons } from './reason-templates.ts';
import { filmEffective } from './overrides.ts';
import { admittedReasons, reasonFilms } from './recommend-core.ts';
import { engineProfile } from './recommend-service.ts';
import { inWindow, releaseList, type ReleaseItem, type ReleaseList, type ReleaseListWindow } from './release-list.ts';
import { requestDay } from './request-day.ts';
import type { Runtime } from './runtime.ts';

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
  const ranked = await recommend({ request, profile, catalogVersion: rt.catalogVersion, today }, { source: rt.source });
  const items = admittedReasons(ranked.items, await admittedFor(rt, profile.viewer, company === 'kids'));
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

/** The items without a never genre: among their genres, and for a catalogue film among its wider kinds too. */
async function withoutNever(db: Db, items: readonly ReleaseItem[], never: readonly string[] = []): Promise<ReleaseItem[]> {
  if (never.length === 0) return [...items];
  const { rows } = await db.execute<{ id: string }>(sql`
    select f.id from ${filmEffective} f where f.id = any(${textArray(items.map((i) => i.id))}) and not ${withoutNeverSql(never)}`);
  const leftOut = new Set(rows.map((r) => r.id));
  // A film outside the catalogue has only the genres of its release row.
  return items.filter((i) => !leftOut.has(i.id) && neverOk(i, { neverGenres: new Set(never) }));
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

  const kept = (await withoutNever(rt.db, list.items, stated?.neverGenres)).filter((i) => !profile.excludeIds.has(i.id) && !profile.likedIds.has(i.id));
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
