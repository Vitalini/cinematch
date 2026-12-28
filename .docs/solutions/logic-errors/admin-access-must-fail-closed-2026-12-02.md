---
title: Admin access must fail closed
module: admin
date: 2026-12-02
last_updated: 2026-12-27
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "A short admin token fell back to local mode"
  - "A reverse proxy made production traffic look local"
  - "Admin GET routes accepted cross-site requests"
  - "A local request sent while the server started got 403 or 404 once"
root_cause: logic_error
resolution_type: code_fix
tags: [security, admin, configuration, nextjs, startup]
---

# Admin access must fail closed

**Lesson:** invalid credentials must disable access, production local mode must be explicit, and cross-site checks must cover reads as well as writes.

## Cause
A short token fell back to local mode. A default reverse proxy supplied a loopback Host without forwarding headers, so proxied requests looked local. Admin GET routes lacked the cross-site check.

## Fix
- An `ADMIN_TOKEN` shorter than 24 characters disables admin access: 404 and status `{ available: false }`. Whitespace-only tokens also count as too short.
- Production local mode requires `ADMIN_LOCAL=1` or `true`. Development keeps local mode without it. Existing loopback checks remain in place.
- Every admin API request with `Sec-Fetch-Site: cross-site` gets `403 cross_origin`, including GET and status. Requests without the header still work.
- Cache settings on `globalThis` so separate route bundles emit only one short-token warning per process.

## Check the socket before trusting local access
The public API uses the same `isLocal` check. At startup, `src/instrumentation.ts` installs the peer stamp for HTTP and HTTPS. Replace any client value with the signed socket address. A request with a missing or forged stamp is not local: 403 on the public API, 404 on the admin. Never fall back to Host alone.

Require a loopback peer and Host. Refuse `Forwarded` and any non-loopback entry in `X-Forwarded-For`. Check Origin and cross-site requests too. A plain proxy on this machine that supplies a loopback Host and no forwarding headers looks local. Do not expose the local route through it.

In `src/server/public/__tests__/access.test.ts`, check missing and forged stamps on both the request and its preflight. Neither may start work.

## Requests already held when the server starts
**Problem:** a request from the same machine, sent while the server was starting, was refused once.

**Cause:** Next.js listens first and holds early requests until its handlers are ready. `register()` in the instrumentation hook runs in between. A wrapper installed there for later `request` events never sees the held requests, so they had no stamp and the local check refused them.

**Fix:** at install, `installPeerTag` also stamps the first pending HTTP request of each socket, from the address of that socket. The scan reads Node.js internals. If it fails, the start goes on and the requests it did not reach stay refused. No header proves a local caller.

**Still refused at start:** early HTTPS requests (dev mode) and pipelined requests queued behind another.

**Rule:** code in the instrumentation hook must not assume that no request exists yet. A check that fails closed turns that gap into a wrong refusal.

**Check:** in `src/server/admin/__tests__/peer.test.ts`, send requests, hold them, then install. Each must carry the address of its own socket. Also break the internals: the install must not throw.

## Detect it again
Check short tokens with local mode enabled, production without the local switch, and cross-site GET, POST and status requests. A configured token must never fall back to local access.
