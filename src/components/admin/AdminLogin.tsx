'use client';

import { KeyRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { t } from '../../i18n/index.ts';
import { admin, AdminApiError, errorMessage, rememberAdminAvailable } from './admin-client.ts';
import { AdminHeader, Field } from './ui.tsx';

/** The token form of token mode. The token goes to the server once and is never kept in the page. */
export function AdminLogin() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await admin.post('/session', { token });
      setToken('');
      rememberAdminAvailable(true);
      router.replace('/admin');
      router.refresh();
    } catch (err) {
      setError(err instanceof AdminApiError && err.code === 'unauthorized' ? t.admin.login.wrong : errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <div className="admin admin-login">
      <AdminHeader title={t.admin.login.title} lead={t.admin.login.lead} />
      <form className="panel admin-login-form" onSubmit={submit}>
        <Field label={t.admin.login.label} error={error}>
          {(id) => (
            <input
              id={id}
              className="text-input"
              type="password"
              autoComplete="current-password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
              aria-invalid={error ? true : undefined}
            />
          )}
        </Field>
        <button type="submit" className="button" disabled={busy || token.length === 0}>
          <KeyRound className="icon" aria-hidden="true" />
          {busy ? t.admin.login.working : t.admin.login.submit}
        </button>
      </form>
    </div>
  );
}
