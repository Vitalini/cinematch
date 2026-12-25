import { isLocal } from '../admin/access.ts';
import { routeWith } from '../route.ts';
import { fail } from './respond.ts';
import { getPublicRuntime, type PublicRuntime } from './runtime.ts';

/**
 * Wraps a handler for a public route: callers on this machine only, and a log line with the
 * operation, the status and the error class. An error message can hold what the caller typed, so
 * it is never printed.
 */
export function publicRoute(operation: string, handler: (rt: PublicRuntime, req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  const run = routeWith(getPublicRuntime, (err) => console.error(`[cinematch] public ${operation} 500 ${err instanceof Error ? err.constructor.name : typeof err}`))(handler);
  return async (req) => (isLocal(req.headers) ? run(req) : fail(403, 'forbidden', 'The public API answers only callers on the same machine.'));
}
