import { minorRule } from '../engine/age.ts';
import type { Viewer } from '../engine/types.ts';

/** The age rule of an answer: the child rule under 13, the teen rule from 13 to 17. */
export type LookupSuitability = 'child' | 'teen';

/** The rule of a viewer under 18; null for an adult and for a viewer with no year of birth. */
export function suitabilityOf(viewer: Viewer | undefined): LookupSuitability | null {
  const rule = minorRule(viewer);
  return rule.childAge != null ? 'child' : rule.teenAge != null ? 'teen' : null;
}
