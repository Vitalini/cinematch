'use client';

import { useId } from 'react';

/** A row of pill-shaped radio buttons with a visible legend; `value` null leaves every radio unchecked. */
export function RadioGroup<T extends string>({
  legend,
  options,
  value,
  onChange,
  testId,
}: {
  legend: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T | null;
  onChange(v: T): void;
  testId?: string;
}) {
  const name = useId();
  return (
    <fieldset data-testid={testId}>
      <legend>{legend}</legend>
      <div className="segmented">
        {options.map((o) => (
          <label key={o.value} className="segment">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} data-value={o.value} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
