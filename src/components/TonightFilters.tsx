'use client';

import { SlidersHorizontal } from 'lucide-react';
import type { Company } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import { RadioGroup } from './RadioGroup.tsx';

export const RUNTIMES = ['any', '90', '100', '120', '150'] as const;
export type Runtime = (typeof RUNTIMES)[number];
const COMPANIES: Company[] = ['solo', 'couple', 'kids'];

/** The company with the longest name: the limits line keeps room for it before the company is known. */
export const LONGEST_COMPANY = COMPANIES.reduce((a, b) => (t.company[b].length > t.company[a].length ? b : a));

/** The id of the "Change limits" button, for the focus when another control opens the limits. */
export const FILTERS_TOGGLE = 'filters-toggle';

const runtimeLabel = (r: Runtime) => (r === 'any' ? t.runtime.any : t.runtime.upTo(Number(r)));

/** The minutes of a length; null for any. */
export const minutesOf = (r: Runtime): number | null => (r === 'any' ? null : Number(r));

/** The limits in one line: "Solo · up to 120 min"; the length alone until the company is known. */
export const limitsLine = (minutes: number | null, company: Company | null) => {
  if (!company) return minutes == null ? t.runtime.any : t.runtime.upTo(minutes);
  return `${t.company[company]} · ${minutes == null ? t.runtime.any : t.runtime.within(minutes)}`;
};

/**
 * The company and the length, behind "Change limits" on the line that names them. A choice applies
 * at once; "Done" only closes the panel. The page holds `open`, so a card can open the limits.
 */
export function TonightFilters({
  open,
  onOpen,
  onDone,
  runtime,
  onRuntime,
  company,
  onCompany,
  preset,
}: {
  open: boolean;
  onOpen(open: boolean): void;
  onDone(): void;
  runtime: Runtime;
  onRuntime(r: Runtime): void;
  company: Company | null;
  onCompany(c: Company): void;
  /** The company comes from the About you answers. */
  preset: boolean;
}) {
  return (
    <div className="limits">
      <div className="limits-row">
        <SlidersHorizontal className="icon" aria-hidden="true" />
        <div className="limits-text">
          <p className="limits-line" data-testid="limits-line">
            {limitsLine(minutesOf(runtime), company)}
          </p>
          <span className="limits-room" aria-hidden="true">
            {limitsLine(minutesOf(runtime), LONGEST_COMPANY)}
          </span>
        </div>
        <button type="button" className="link-button" id={FILTERS_TOGGLE} aria-expanded={open} aria-controls="tonight-filters" onClick={() => onOpen(!open)} data-testid="filters-toggle">
          {t.tonight.changeLimits}
        </button>
      </div>
      <div className="limits-panel panel" id="tonight-filters" role="group" aria-label={t.tonight.limitsGroup} hidden={!open} data-testid="filters-panel">
        <div>
          <RadioGroup legend={t.company.legend} value={company} onChange={onCompany} options={COMPANIES.map((c) => ({ value: c, label: t.company[c] }))} />
          {preset && (
            <p className="help" data-testid="company-preset">
              {t.company.preset}
            </p>
          )}
        </div>
        <RadioGroup legend={t.runtime.legend} value={runtime} onChange={onRuntime} options={RUNTIMES.map((r) => ({ value: r, label: runtimeLabel(r) }))} />
        <button type="button" className="button button-ghost" onClick={onDone} data-testid="limits-done">
          {t.tonight.limitsDone}
        </button>
      </div>
    </div>
  );
}
