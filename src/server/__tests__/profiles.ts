import { vi } from 'vitest';
import type { Db } from '../../db/client.ts';
import { handleSession } from '../api.ts';
import type { Runtime } from '../runtime.ts';

/** Starts a profile the way the page does. Its cookie, as a request sends it. */
export async function newProfile(rt: Runtime): Promise<string> {
  const res = await handleSession(rt, new Request('http://localhost/api/v1/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
  return res.headers.get('set-cookie')!.split(';')[0]!;
}

export const profileIdOf = (cookie: string) => decodeURIComponent(cookie.split('=')[1]!).split('.')[0]!;

/** Makes each profile update that sets `column` fail inside its transaction; every other query runs as usual. */
export function failUpdate(db: Db, column: string, error: Error) {
  const transaction = db.transaction.bind(db);
  return vi.spyOn(db, 'transaction').mockImplementation(((run: (tx: Db) => Promise<unknown>) =>
    transaction(async (tx) => {
      const real = tx.update.bind(tx);
      tx.update = ((table: Parameters<typeof real>[0]) => {
        const query = real(table);
        return { set: (values: Record<string, unknown>) => (column in values ? { where: () => Promise.reject(error) } : query.set(values)) };
      }) as never;
      return run(tx as unknown as Db);
    })) as never);
}
