'use client';

import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Company } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import { FreeTextInput } from './FreeTextInput.tsx';
import { RadioGroup } from './RadioGroup.tsx';

export const RUNTIMES = ['any', '90', '100', '120', '150'] as const;
export type Runtime = (typeof RUNTIMES)[number];
const COMPANIES: Company[] = ['solo', 'couple', 'kids'];

/** The id of the row's button, for the focus when another control opens the limits. */
export const FILTERS_TOGGLE = 'filters-toggle';

const runtimeLabel = (r: Runtime) => (r === 'any' ? t.runtime.any : t.runtime.upTo(Number(r)));

/** What the closed row says: "Any length · Solo"; the runtime alone until the company is known. */
export const filtersSummary = (runtime: Runtime, company: Company | null) => t.tonight.filtersSummary(runtimeLabel(runtime), company ? t.company[company] : null);

/**
 * The typed request, the runtime limit and the company, behind one row under the moods. The row
 * names the limits in force; the panel starts closed on every visit and stores nothing. The page holds
 * `open`, so a card can open the limits.
 */
export function TonightFilters({
  open,
  onOpen,
  text,
  onText,
  onSubmit,
  runtime,
  onRuntime,
  company,
  onCompany,
  companyNote,
}: {
  open: boolean;
  onOpen(open: boolean): void;
  text: string;
  onText(text: string): void;
  onSubmit(text: string): void;
  runtime: Runtime;
  onRuntime(r: Runtime): void;
  company: Company | null;
  onCompany(c: Company): void;
  companyNote?: ReactNode;
}) {
  return (
    <div className="filters">
      <button type="button" className="filters-toggle" id={FILTERS_TOGGLE} aria-expanded={open} aria-controls="tonight-filters" onClick={() => onOpen(!open)} data-testid="filters-toggle">
        <SlidersHorizontal className="icon" aria-hidden="true" />
        <span className="filters-text">
          <span>{t.tonight.filters}</span>
          <span className="filters-summary" data-testid="filters-summary">
            {filtersSummary(runtime, company)}
          </span>
        </span>
        <ChevronDown className="icon filters-chevron" aria-hidden="true" />
      </button>
      <div className="filters-panel" id="tonight-filters" role="group" aria-label={t.tonight.filtersGroup} hidden={!open} data-testid="filters-panel">
        <FreeTextInput text={text} onChange={onText} onSubmit={onSubmit} />
        <RadioGroup legend={t.runtime.legend} value={runtime} onChange={onRuntime} options={RUNTIMES.map((r) => ({ value: r, label: runtimeLabel(r) }))} />
        <RadioGroup legend={t.company.legend} value={company} onChange={onCompany} options={COMPANIES.map((c) => ({ value: c, label: t.company[c] }))} note={companyNote} />
      </div>
    </div>
  );
}
