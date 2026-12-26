import { presetCompany } from '../engine/about.ts';
import { anyRule, minorRule } from '../engine/age.ts';
import type { Company } from '../engine/types.ts';
import type { AboutYou } from '../server/about-answers.ts';
import type { Understood } from '../server/recommend-core.ts';
import type { Removal } from '../server/request-parts.ts';
import { api } from './api-client.ts';
import { LOAD_LIMIT_MS } from './LoadState.tsx';
import type { TonightRequest } from './tonight-session.ts';
import { rememberSummary, type Summary } from './visitor.ts';

/** The Watching chip the About you company answer sets, and whether one single answer set it (Tonight then says so). */
export interface Preset {
  company: Company;
  fromAnswer: boolean;
}

export function presetOf(about: Pick<AboutYou, 'watchWith'> | null): Preset {
  const watchWith = about?.watchWith ?? [];
  return { company: presetCompany(watchWith), fromAnswer: watchWith.length === 1 };
}

/**
 * The profile as Tonight needs it: the summary, its two counts kept for the next first paint,
 * the preset chip, and whether an age rule applies (`minor`), which closes "Coming soon". The answers
 * and the year of birth stay in this call; nothing else is kept. The new releases wait for this answer,
 * so a server that hangs ends in an error.
 */
export async function tonightProfile(): Promise<{ summary: Summary; preset: Preset; minor: boolean }> {
  const p = await api<Summary & { birthYear: number | null; about: Pick<AboutYou, 'watchWith'> | null }>('/api/v1/profile', { timeoutMs: LOAD_LIMIT_MS });
  const summary = { marked: p.marked, tasteFilms: p.tasteFilms, ...(p.lovedAxes && { lovedAxes: p.lovedAxes }) };
  rememberSummary(summary);
  const viewer = p.birthYear == null ? undefined : { birthYear: p.birthYear, refYear: new Date().getUTCFullYear() };
  return { summary, preset: presetOf(p.about), minor: anyRule(minorRule(viewer)) };
}

/**
 * The company of a request, sent only when the chip differs from the preset: a named company sets
 * the answers' leans aside. A chip not chosen yet (null) sends nothing, and the server applies the
 * same preset; a chosen chip before the preset is known is sent. Once the request's own company is
 * taken back (`dropped`) no preset applies, so the chip is always sent. With kids is sent when the
 * person `chose` it, also when the preset says the same: a typed company replaces a preset, never a choice.
 */
export const companyField = (chip: Company | null, preset: Company | null, { dropped = false, chosen = false } = {}): { company?: Company } =>
  chip == null || (chip === preset && !dropped && !(chosen && chip === 'kids')) ? {} : { company: chip };

/**
 * The company of a kept request under the preset of now. A company that only repeated its own preset
 * was not chosen, so it follows an About you answer changed since, or the profile of another person.
 */
export const keptCompany = (kept: Pick<TonightRequest, 'company' | 'chosen' | 'preset' | 'drop'>, preset: Company | null): Company | null =>
  kept.company === null || (kept.company === kept.preset?.company && !kept.chosen && !kept.drop.includes('company')) ? preset : kept.company;

/** The limits of the form. */
export type Limits = Pick<TonightRequest, 'runtime' | 'company' | 'chosen' | 'familiarity'>;

/** The parts that are fields of the form: the page clears them itself and never sends them as taken back. */
const FORM_PARTS: readonly Removal[] = ['runtime', 'form_company', 'familiarity'];
export const isFormPart = (part: Removal) => FORM_PARTS.includes(part);

/** The form once `part` is taken back. A part of the text leaves the form as it is, so one tap never clears what both say. */
export const formWithout = (form: Limits, part: Removal): Limits => ({
  runtime: part === 'runtime' ? 'any' : form.runtime,
  company: part === 'form_company' ? 'solo' : form.company,
  chosen: part !== 'form_company' && form.chosen,
  familiarity: part === 'familiarity' ? 'any' : form.familiarity,
});

/** The longest running time the picks keep: the length of the request, or what "shorter" comes to for its film when that is less; null for any. */
export function appliedMinutes(understood: Pick<Understood, 'maxRuntimeMin' | 'seedLimits'> | undefined, form: number | null = null): number | null {
  const limits = [understood?.maxRuntimeMin, understood?.seedLimits?.maxRuntimeMin, form].filter((min) => min != null);
  return limits.length ? Math.min(...limits) : null;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The request with the phrase the catalog lacks replaced by the title it is spelled close to: "like Arival" → "like Arrival". */
export function withTitle(text: string, phrase: string, title: string): string {
  const words = phrase.trim().split(/\s+/).map(escapeRegExp);
  return text.replace(new RegExp(words.join('\\s+'), 'i'), () => title);
}
