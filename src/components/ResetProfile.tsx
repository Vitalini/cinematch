'use client';

import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import { api } from './api-client.ts';
import { BirthYearField } from './BirthYearField.tsx';
import { forget } from './session-picks.ts';
import { forgetRequest } from './tonight-session.ts';
import { forgetAboutAsked } from './visitor.ts';

type Step = 'idle' | 'confirm' | 'working' | 'done' | 'failed';

/**
 * The profile panels of the History screen: the year of birth, and the reset that deletes the
 * device profile after a confirmation step built into the page. A reset also forgets that this
 * browser answered the About you step, so the fresh profile is asked again, and the films and the
 * last request of this visit.
 */
export function ResetProfile({ birthYear, onReset }: { birthYear: number | null; onReset(): void }) {
  const [step, setStep] = useState<Step>('idle');
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (step === 'confirm') confirmRef.current?.focus();
  }, [step]);

  const reset = async () => {
    setStep('working');
    try {
      await api('/api/v1/profile', { method: 'DELETE' });
      forgetAboutAsked();
      forget();
      forgetRequest();
      setStep('done');
      onReset();
    } catch {
      setStep('failed');
    }
  };

  return (
    <div className="profile-panels">
      <BirthYearField key={birthYear ?? 'none'} initial={birthYear} />
      <section className="reset panel" aria-labelledby="reset-title" data-testid="reset">
        <h2 className="section-title" id="reset-title">
          {t.reset.title}
        </h2>
        <p className="help">{t.reset.lead}</p>
        {step === 'confirm' || step === 'working' ? (
          <div className="confirm" role="alertdialog" aria-labelledby="reset-confirm-title" aria-describedby="reset-confirm-body">
            <p className="state-title" id="reset-confirm-title">
              {t.reset.confirmTitle}
            </p>
            <p id="reset-confirm-body">{t.reset.confirmBody}</p>
            <div className="banner-actions">
              <button ref={confirmRef} type="button" className="button button-danger" disabled={step === 'working'} onClick={() => void reset()}>
                {step === 'working' ? t.reset.working : t.reset.confirm}
              </button>
              <button type="button" className="button button-ghost" disabled={step === 'working'} onClick={() => setStep('idle')}>
                {t.reset.cancel}
              </button>
            </div>
          </div>
        ) : (
          <div className="banner-actions">
            <button type="button" className="button button-ghost" onClick={() => setStep('confirm')}>
              {t.reset.action}
            </button>
          </div>
        )}
        <div role="status">
          {step === 'done' && <p className="note">{t.reset.done}</p>}
          {step === 'failed' && <p className="note note-error">{t.reset.failed}</p>}
        </div>
      </section>
    </div>
  );
}
