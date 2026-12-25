import { Check } from 'lucide-react';
import type { ReactNode } from 'react';

interface ChoiceChipsProps<T extends string> {
  legend: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  selected: readonly T[];
  disabled?(value: T): boolean;
  onToggle(value: T): void;
  testId: string;
  /** Even columns on a wide screen, for a long list. */
  grid?: boolean;
  /** A short live note at the end of the legend's line, such as a count; it is part of the group's name. */
  note?: ReactNode;
}

/**
 * A question answered with toggle chips that wrap onto more rows, never sideways. A chosen chip
 * shows a check as well as the accent line, so colour is never the only sign. Each chip carries
 * `data-testid="about-chip"` and its value in `data-value`.
 */
export function ChoiceChips<T extends string>({ legend, options, selected, disabled, onToggle, testId, grid, note }: ChoiceChipsProps<T>) {
  return (
    <fieldset className="choice-question" data-testid={testId}>
      <legend>
        {legend}
        {note ? ' ' : null}
        {note}
      </legend>
      <div className={grid ? 'choice-chips choice-chips-grid' : 'choice-chips'}>
        {options.map((o) => {
          const on = selected.includes(o.value);
          return (
            <button key={o.value} type="button" className="choice-chip" aria-pressed={on} disabled={disabled?.(o.value)} onClick={() => onToggle(o.value)} data-testid="about-chip" data-value={o.value}>
              {on && <Check className="icon" aria-hidden="true" />}
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
