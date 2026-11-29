'use client';

import { useId, useState, type FormEvent } from 'react';
import { t } from '../i18n/index.ts';
import { api } from './api-client.ts';
import { markAgeAsked } from './visitor.ts';

export type BirthYearError = keyof typeof t.age.errors;

/** Why a typed year cannot be saved, or null: four digits, from 1900 to this year. */
export function birthYearError(value: string, thisYear: number): BirthYearError | null {
  const v = value.trim();
  if (!v) return 'empty';
  if (!/^\d{4}$/.test(v)) return 'digits';
  const year = Number(v);
  if (year < 1900) return 'early';
  return year > thisYear ? 'future' : null;
}

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'done'; text: string } | { kind: 'error'; text: string };

/**
 * The optional year of birth, saved on the profile with PATCH /api/v1/profile. It has Save, and
 * Remove once a year is set; the step form (`step`, the first Taste visit) has Skip as well. A save
 * or a skip marks the step as answered in this browser. `testId` names the container for the
 * browser specs: `age-step`, `taste-age` or `history-age`.
 */
export function BirthYearField({ initial, step, testId, onDone }: { initial: number | null; step?: boolean; testId: string; onDone?(year: number | null): void }) {
  const id = useId();
  const [value, setValue] = useState(initial == null ? '' : String(initial));
  const [year, setYear] = useState(initial);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const store = async (next: number | null) => {
    setStatus({ kind: 'saving' });
    try {
      await api('/api/v1/profile', { method: 'PATCH', body: { birthYear: next } });
      markAgeAsked();
      setYear(next);
      setValue(next == null ? '' : String(next));
      setStatus({ kind: 'done', text: next == null ? t.age.removed : t.age.saved(next) });
      onDone?.(next);
    } catch {
      setStatus({ kind: 'error', text: t.age.failed });
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const error = birthYearError(value, new Date().getUTCFullYear());
    if (error) setStatus({ kind: 'error', text: t.age.errors[error] });
    else void store(Number(value.trim()));
  };
  const skip = () => {
    markAgeAsked();
    onDone?.(null);
  };

  const saving = status.kind === 'saving';
  const invalid = status.kind === 'error';
  return (
    <section className={step ? 'age panel age-step' : 'age panel'} aria-labelledby={`${id}-title`} data-testid={testId}>
      <h2 className="section-title" id={`${id}-title`}>
        {t.age.title} <span className="age-optional">{t.age.optional}</span>
      </h2>
      <p className="help" id={`${id}-why`}>
        {t.age.why}
      </p>
      <form className="age-form" onSubmit={save} noValidate>
        <label className="visually-hidden" htmlFor={id}>
          {t.age.label}
        </label>
        <input
          id={id}
          className="text-input age-input"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={4}
          autoComplete="bday-year"
          placeholder={t.age.placeholder}
          value={value}
          aria-invalid={invalid}
          aria-describedby={`${id}-why ${id}-status`}
          onChange={(e) => setValue(e.target.value)}
          data-testid="birth-year-input"
        />
        <button type="submit" className="button button-small" disabled={saving} data-testid="age-save">
          {t.age.save}
        </button>
        {step && (
          <button type="button" className="button button-ghost button-small" disabled={saving} onClick={skip} data-testid="age-skip">
            {t.age.skip}
          </button>
        )}
        {year != null && (
          <button type="button" className="button button-ghost button-small" disabled={saving} onClick={() => void store(null)} data-testid="age-remove">
            {t.age.remove}
          </button>
        )}
      </form>
      <p className={invalid ? 'note note-error' : 'note'} id={`${id}-status`} role="status">
        {status.kind === 'done' || status.kind === 'error' ? status.text : ''}
      </p>
    </section>
  );
}
