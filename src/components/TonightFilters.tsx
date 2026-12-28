'use client';

import { SlidersHorizontal } from 'lucide-react';
import type { Company } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import { closesOnEscape } from './escape.ts';
import { RadioGroup } from './RadioGroup.tsx';

export const RUNTIMES = ['any', '90', '100', '120', '150'] as const;
export type Runtime = (typeof RUNTIMES)[number];
export const FAMILIARITIES = ['any', 'less'] as const;
/** "Less widely known" keeps the films at or under a fixed bound of fame; the picks never widen it. */
export type Familiarity = (typeof FAMILIARITIES)[number];
const COMPANIES: Company[] = ['solo', 'couple', 'kids'];

/** The company with the longest name: the limits line keeps room for it before the company is known. */
export const LONGEST_COMPANY = COMPANIES.reduce((a, b) => (t.company[b].length > t.company[a].length ? b : a));

/** The id of the "Change limits" button, for the focus when another control opens the limits. */
export const FILTERS_TOGGLE = 'filters-toggle';

const runtimeLabel = (r: Runtime) => (r === 'any' ? t.runtime.any : t.runtime.upTo(Number(r)));

/** The minutes of a length; null for any. */
export const minutesOf = (r: Runtime): number | null => (r === 'any' ? null : Number(r));

/** The limits in one line: "Solo · up to 120 min · less widely known"; without the company until it is known. */
export const limitsLine = (minutes: number | null, company: Company | null, less = false) => {
  const length = minutes == null ? t.runtime.any : company ? t.runtime.within(minutes) : t.runtime.upTo(minutes);
  return [...(company ? [t.company[company]] : []), length, ...(less ? [t.familiarity.lessWithin] : [])].join(' · ');
};

/**
 * The company, the length and how well known the films are, behind "Change limits" on the line
 * that names them. A choice applies at once; "Done" and Escape only close the panel. The page holds `open`, so a card can open the limits.
 */
export function TonightFilters({
  open,
  onOpen,
  onDone,
  runtime,
  onRuntime,
  familiarity,
  onFamiliarity,
  company,
  onCompany,
  preset,
}: {
  open: boolean;
  onOpen(open: boolean): void;
  onDone(): void;
  runtime: Runtime;
  onRuntime(r: Runtime): void;
  familiarity: Familiarity;
  onFamiliarity(f: Familiarity): void;
  company: Company | null;
  onCompany(c: Company): void;
  /** The company comes from the About you answers. */
  preset: boolean;
}) {
  return (
    <div className="limits" onKeyDown={(e) => open && closesOnEscape(e) && onDone()}>
      <div className="limits-row">
        <SlidersHorizontal className="icon" aria-hidden="true" />
        <div className="limits-text">
          <p className="limits-line" data-testid="limits-line">
            {limitsLine(minutesOf(runtime), company, familiarity === 'less')}
          </p>
          <span className="limits-room" aria-hidden="true">
            {limitsLine(minutesOf(runtime), LONGEST_COMPANY, familiarity === 'less')}
          </span>
        </div>
        <button type="button" className="link-button" id={FILTERS_TOGGLE} aria-expanded={open} aria-controls="tonight-filters" onClick={() => onOpen(!open)} data-testid="filters-toggle">
          {t.tonight.changeLimits}
        </button>
      </div>
      <div className="limits-panel panel" id="tonight-filters" role="group" aria-label={t.tonight.limitsGroup} hidden={!open} data-testid="filters-panel">
        <div>
          <RadioGroup legend={t.company.legend} value={company} onChange={onCompany} onAgain={onCompany} options={COMPANIES.map((c) => ({ value: c, label: t.company[c] }))} />
          {preset && (
            <p className="help" data-testid="company-preset">
              {t.company.preset}
            </p>
          )}
        </div>
        <RadioGroup legend={t.runtime.legend} value={runtime} onChange={onRuntime} options={RUNTIMES.map((r) => ({ value: r, label: runtimeLabel(r) }))} />
        <RadioGroup legend={t.familiarity.legend} value={familiarity} onChange={onFamiliarity} options={FAMILIARITIES.map((f) => ({ value: f, label: t.familiarity[f] }))} />
        <button type="button" className="button button-ghost" onClick={onDone} data-testid="limits-done">
          {t.tonight.limitsDone}
        </button>
      </div>
    </div>
  );
}
