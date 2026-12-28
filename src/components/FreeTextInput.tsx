'use client';

import { ArrowRight, Sparkle } from 'lucide-react';
import { useId, useState, type FormEvent, type Ref } from 'react';
import { t } from '../i18n/index.ts';
import { MAX_REQUEST } from '../server/text-limits.ts';
import { FieldFull } from './FieldFull.tsx';

/** One letter says nothing about a film. */
const MIN_TEXT = 2;
/** The letters a person sees: "é" is one, also when it is typed as a letter and a mark. */
const lettersIn = (text: string) => [...new Intl.Segmenter().segment(text)].length;

/** The free-text request: "a dark thriller under 2 hours", "like Arrival but lighter". The page holds the text. */
export function FreeTextInput({ text, onChange, onSubmit, ref }: { text: string; onChange(text: string): void; onSubmit(text: string): void; ref?: Ref<HTMLInputElement> }) {
  const id = useId();
  const [short, setShort] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const typed = text.trim();
    if (lettersIn(typed) >= MIN_TEXT) return onSubmit(typed);
    if (!typed) return;
    setShort(true);
    e.currentTarget.querySelector('input')?.focus();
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
          maxLength={MAX_REQUEST}
          placeholder={t.tonight.textPlaceholder}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => {
            onChange(e.target.value);
            setShort(false);
          }}
        />
        <button className="button" type="submit" disabled={!text.trim()}>
          {t.tonight.textSubmit}
          <ArrowRight className="icon" aria-hidden="true" />
        </button>
      </div>
      <div aria-live="polite">
        {short && (
          <p className="note" data-testid="text-short">
            {t.tonight.textShort}
          </p>
        )}
        <FieldFull field={id} text={text} max={MAX_REQUEST} />
      </div>
    </form>
  );
}
