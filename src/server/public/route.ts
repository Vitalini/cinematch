import type { z } from 'zod';
import { loadEnv } from '../../config/env.ts';
import { routeWith } from '../route.ts';
import { callerOf, publicAccess, type PublicAccess } from './access.ts';
import { createLimiter, type Limiter } from './limiter.ts';
import { busy, fail, readBody, readParams } from './respond.ts';
import { getPublicCatalog, publicRuntime, type PublicRuntime } from './runtime.ts';
import { createSlot, type Slot } from './slot.ts';
import { startWork, WorkStopped } from './work.ts';

type Method = 'GET' | 'POST';

/** One operation of the public API. */
export interface Operation<S extends z.ZodType> {
  /** The word in the log line. */
  name: string;
  /** `engine` for a call that ranks or embeds, `lookup` for a search or the facts of a film. */
  slot: 'engine' | 'lookup';
  /** The body of a POST; the query and path parameters of a GET. */
  request: S;
  answer(rt: PublicRuntime, input: z.output<S>): Promise<Response>;
}

interface Guards {
  access: PublicAccess;
  limiter: Limiter;
  slots: Record<Operation<z.ZodType>['slot'], Slot>;
}

const GUARDS = Symbol.for('cinematch.public-guards');

/** The settings, the limiter and the slots, on `globalThis` because route bundles do not share modules. */
function guards(): Guards {
  const holder = globalThis as { [GUARDS]?: Guards };
  if (!holder[GUARDS]) {
    const env = loadEnv();
    const access = publicAccess(env);
    const fair = access.mode === 'open';
    holder[GUARDS] = {
      access,
      limiter: createLimiter({ perCaller: env.PUBLIC_API_RATE_PER_MIN ?? 60, total: env.PUBLIC_API_TOTAL_PER_MIN ?? 600 }),
      slots: {
        // The database runs in this process, so one costly call at a time leaves it to the screens.
        engine: createSlot({ running: 1, waiting: 4, waitMs: 10_000, fair }),
        lookup: createSlot({ running: 2, waiting: 20, waitMs: 5_000, fair }),
      },
    };
  }
  return holder[GUARDS];
}

const forbidden = () => fail(403, 'forbidden', 'The PUBLIC_API setting of this server does not allow this caller.');

type Context = { params: Promise<Record<string, string | string[] | undefined>> };

/** The checks of one admitted caller, cheapest first: the limit, the size and shape of the input, a free slot, the maintenance gate. */
async function serve<S extends z.ZodType>(method: Method, op: Operation<S>, address: string, req: Request, context?: Context): Promise<Response> {
  const { limiter, slots } = guards();
  const verdict = limiter.take(address);
  if (!verdict.ok) return verdict.over === 'total' ? busy(verdict.retryAfterS) : fail(429, 'rate_limited', 'Too many calls in the last minute.', { headers: { 'retry-after': String(verdict.retryAfterS) } });
  const input = method === 'POST' ? await readBody(req, op.request) : readParams(req, op.request, await context?.params);
  if (!input.ok) return input.res;
  const leave = await slots[op.slot].enter(address, req.signal);
  if (!leave) return busy();
  let restMs = 0;
  // An error message can hold what the caller typed, so only its class is printed.
  const log = (err: unknown) => console.error(`[cinematch] public ${op.name} 500 ${err instanceof Error ? err.constructor.name : typeof err}`);
  const run = routeWith(getPublicCatalog, log)(async (catalog) => {
    const work = startWork(req.signal);
    try {
      return await op.answer(publicRuntime(catalog, work), input.value);
    } catch (err) {
      if (err instanceof WorkStopped) return busy();
      throw err;
    } finally {
      const owed = await work.end();
      if (op.slot === 'engine') restMs = owed;
    }
  });
  try {
    return await run(req);
  } finally {
    leave(restMs);
  }
}

/** The exports of a public route file: its method and `OPTIONS`. Every public call goes through here. */
export function publicRoute<M extends Method, S extends z.ZodType>(method: M, op: Operation<S>): Record<M | 'OPTIONS', (req: Request, context?: Context) => Promise<Response>> {
  const allowed = (answer: (address: string, req: Request, context?: Context) => Response | Promise<Response>) => async (req: Request, context?: Context) => {
    const caller = callerOf(req.headers, guards().access);
    if (!caller) return forbidden();
    const res = await answer(caller.address, req, context);
    for (const [name, value] of Object.entries(caller.cors)) res.headers.set(name, value);
    return res;
  };
  const preflight = () =>
    new Response(null, {
      status: 204,
      headers: { 'access-control-allow-methods': `${method}, OPTIONS`, 'access-control-allow-headers': 'Content-Type', 'access-control-max-age': '600' },
    });
  return { [method]: allowed((address, req, context) => serve(method, op, address, req, context)), OPTIONS: allowed(preflight) } as ReturnType<typeof publicRoute<M, S>>;
}
