'use client';

import { CircleAlert, LoaderCircle, type LucideIcon } from 'lucide-react';
import { useId, type CSSProperties, type ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import { errorMessage } from './admin-client.ts';

/** The title block of an admin screen: eyebrow, serif title, a lead and optional actions. */
export function AdminHeader({ title, lead, actions }: { title: string; lead?: string; actions?: ReactNode }) {
  return (
    <header className="admin-head">
      <div>
        <p className="eyebrow">{t.admin.eyebrow}</p>
        <h1 className="page-title admin-title">{title}</h1>
        {lead && <p className="lead">{lead}</p>}
      </div>
      {actions && <div className="admin-head-actions">{actions}</div>}
    </header>
  );
}

export function LoadingState({ label = t.admin.loading }: { label?: string }) {
  return (
    <div className="admin-loading" role="status">
      <LoaderCircle className="icon admin-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/** A failed load with the dictionary message and a retry button. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="state state-error" role="alert">
      <CircleAlert className="state-icon" aria-hidden="true" />
      <p>{errorMessage(error)}</p>
      {onRetry && (
        <div className="banner-actions">
          <button type="button" className="button button-ghost button-small" onClick={onRetry}>
            {t.admin.retry}
          </button>
        </div>
      )}
    </div>
  );
}

export function EmptyState({ Icon, title, text, action }: { Icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="state">
      <Icon className="state-icon" aria-hidden="true" />
      <h2 className="state-title">{title}</h2>
      {text && <p>{text}</p>}
      {action && <div className="banner-actions">{action}</div>}
    </div>
  );
}

/** A small pill; `tone` picks the colour: accent for attention, danger for a failure, quiet otherwise. */
export interface Notice {
  text: string;
  tone?: 'error';
}

/** What the last action did, read out politely; it stays in view at the end of its panel until the next action. */
export function AdminNotice({ notice }: { notice: Notice | null }) {
  return (
    <div className="admin-notice" role="status" data-testid="admin-notice">
      {notice && <p className={notice.tone}>{notice.text}</p>}
    </div>
  );
}

export function Pill({ children, tone = 'quiet' }: { children: ReactNode; tone?: 'quiet' | 'accent' | 'danger' | 'ok' }) {
  return <span className={`admin-pill admin-pill-${tone}`}>{children}</span>;
}

export function JobStatusPill({ status }: { status: string }) {
  const tone = status === 'running' ? 'accent' : status === 'done' ? 'ok' : status === 'failed' || status === 'interrupted' ? 'danger' : 'quiet';
  return <Pill tone={tone}>{t.admin.job.status[status] ?? status}</Pill>;
}

/** A labelled form field; the control receives the id, and help or an error sits under it. */
export function Field({ label, help, error, aside, children }: { label: string; help?: ReactNode; error?: string | null; aside?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="admin-field">
      <div className="admin-field-head">
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
        {aside}
      </div>
      {children(id)}
      {error ? <p className="help note-error">{error}</p> : help ? <p className="help">{help}</p> : null}
    </div>
  );
}

/** An on/off switch built on a checkbox, so it keeps native keyboard and form behaviour. */
export function Switch({ checked, onChange, label, help, disabled }: { checked: boolean; onChange(next: boolean): void; label: string; help?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="admin-switch-row">
      <input id={id} type="checkbox" role="switch" className="admin-switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>
        <span>{label}</span>
        {help && <span className="help">{help}</span>}
      </label>
    </div>
  );
}

/** A labelled share as a bar: `value` in percent. */
export function MeterRow({ label, value }: { label: string; value: number }) {
  return (
    <li>
      <span className="bar-label">{label}</span>
      <span className="bar-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <span className="bar" style={{ '--share': value / 100 } as CSSProperties} />
      </span>
      <span className="bar-value">{t.admin.percent(value)}</span>
    </li>
  );
}
