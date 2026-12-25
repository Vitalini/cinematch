import { gated } from './gate.ts';

/**
 * Makes the wrapper of a group of Next.js routes: the runtime `getRuntime` gives, a JSON 500 on any
 * failure, and the maintenance gate (503 `maintenance` while a restore swaps the database). `log`
 * gets the error of a failed request and decides what of it may be printed.
 */
export function routeWith<R>(getRuntime: () => Promise<R>, log: (err: unknown) => void) {
  return (handler: (rt: R, req: Request) => Promise<Response>) =>
    (req: Request): Promise<Response> =>
      gated(async () => {
        try {
          return await handler(await getRuntime(), req);
        } catch (err) {
          log(err);
          return new Response(JSON.stringify({ error: { code: 'server_error', message: 'The server could not answer this request.' } }), {
            status: 500,
            headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          });
        }
      });
}
