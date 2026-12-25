import { anyRule, minorRule } from '../engine/age.ts';
import type { Viewer } from '../engine/types.ts';
import { loadAboutYou } from './about-store.ts';
import { viewerOf } from './profile.ts';
import type { Runtime } from './runtime.ts';

/** The age rule of a lookup: the child rule under 13, the teen rule from 13 to 17. */
export type LookupSuitability = 'child' | 'teen';

export interface LookupRule {
  suitability: LookupSuitability;
  /** The films a lookup may name. A series carries no age data, so it is never one of them. */
  only: ReadonlySet<string>;
}

/** The rule of a viewer under 18; null for an adult and for a viewer with no year of birth. */
export function suitabilityOf(viewer: Viewer | undefined): LookupSuitability | null {
  const rule = minorRule(viewer);
  return rule.childAge != null ? 'child' : rule.teenAge != null ? 'teen' : null;
}

/** The films the picks admit for a viewer under 18, with the kids rule too when `kids`; undefined when no age rule applies. */
export async function admittedFor(rt: Pick<Runtime, 'admitted'>, viewer: Viewer | undefined, kids = false): Promise<ReadonlySet<string> | undefined> {
  const rule = minorRule(viewer);
  return anyRule(rule) ? rt.admitted({ ...rule, kids }) : undefined;
}

export const profileViewer = async (rt: Pick<Runtime, 'db'>, profileId: string | null): Promise<Viewer | undefined> =>
  profileId ? viewerOf((await loadAboutYou(rt.db, profileId)).birthYear) : undefined;

/**
 * What a lookup of this profile may name, or null when it may name every title. It reads the year
 * of birth on every call. When it fails the lookup fails too: it never answers without the rule.
 */
export async function lookupRule(rt: Pick<Runtime, 'db' | 'admitted'>, profileId: string | null): Promise<LookupRule | null> {
  const viewer = await profileViewer(rt, profileId);
  const suitability = suitabilityOf(viewer);
  const only = await admittedFor(rt, viewer);
  return suitability && only ? { suitability, only } : null;
}
