'use client';

import { useId } from 'react';

/** A row of pill-shaped radio buttons with a visible legend. */
export function RadioGroup<T extends string>({ legend, options, value, onChange }: { legend: string; options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange(v: T): void }) {
  const name = useId();
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="segmented">
        {options.map((o) => (
          <label key={o.value} className="segment">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
