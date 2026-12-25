'use client';

import { ArrowRight, Sparkle } from 'lucide-react';
import { useId, type FormEvent, type Ref } from 'react';
import { t } from '../i18n/index.ts';

/** The free-text request: "a dark thriller under 2 hours", "like Arrival but lighter". The page holds the text. */
export function FreeTextInput({ text, onChange, onSubmit, ref }: { text: string; onChange(text: string): void; onSubmit(text: string): void; ref?: Ref<HTMLInputElement> }) {
  const id = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) onSubmit(text.trim());
  };
  return (
    <form className="text-form" onSubmit={submit} role="search">
      <label className="visually-hidden" htmlFor={id}>
        {t.tonight.textLabel}
      </label>
      <div className="text-row">
        <Sparkle className="icon" aria-hidden="true" />
        <input
          id={id}
          ref={ref}
          className="text-input"
          type="text"
          value={text}
          maxLength={300}
          placeholder={t.tonight.textPlaceholder}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => onChange(e.target.value)}
        />
        <button className="button" type="submit" disabled={!text.trim()}>
          {t.tonight.textSubmit}
          <ArrowRight className="icon" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
