'use client';

import { Search } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { t } from '../i18n/index.ts';

/** The free-text request: "a dark thriller under 2 hours", "like Arrival but lighter". */
export function FreeTextInput({ onSubmit, disabled }: { onSubmit(text: string): void; disabled?: boolean }) {
  const [text, setText] = useState('');
  const id = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) onSubmit(text.trim());
  };
  return (
    <form className="text-form" onSubmit={submit} role="search">
      <label className="field-label" htmlFor={id}>
        {t.tonight.textLabel}
      </label>
      <div className="text-row">
        <input
          id={id}
          className="text-input"
          type="text"
          value={text}
          maxLength={300}
          placeholder={t.tonight.textPlaceholder}
          aria-describedby={`${id}-help`}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => setText(e.target.value)}
        />
        <button className="button" type="submit" disabled={disabled || !text.trim()}>
          <Search className="icon" aria-hidden="true" />
          {t.tonight.textSubmit}
        </button>
      </div>
      <p className="help" id={`${id}-help`}>
        {t.tonight.textHelp}
      </p>
    </form>
  );
}
