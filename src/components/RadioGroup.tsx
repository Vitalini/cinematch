'use client';

import { useId, type ReactNode } from 'react';

/**
 * A row of pill-shaped radio buttons with a visible legend; `value` null leaves every radio unchecked.
 * A `note` shows under the row and describes the group.
 */
export function RadioGroup<T extends string>({
  legend,
  options,
  value,
  onChange,
  onAgain,
  testId,
  note,
}: {
  legend: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T | null;
  onChange(v: T): void;
  /** A tap on the radio that is checked already, for a group where a preset and a choice differ. */
  onAgain?(v: T): void;
  testId?: string;
  note?: ReactNode;
}) {
  const name = useId();
  return (
    <fieldset data-testid={testId} aria-describedby={note ? `${name}-note` : undefined}>
      <legend>{legend}</legend>
      <div className="segmented">
        {options.map((o) => (
          <label key={o.value} className="segment">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} onClick={() => value === o.value && onAgain?.(o.value)} data-value={o.value} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {note && (
        <p className="help" id={`${name}-note`}>
          {note}
        </p>
      )}
    </fieldset>
  );
}
