---
title: Admin access must fail closed
module: admin
date: 2026-12-02
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "A short admin token fell back to local mode"
  - "A reverse proxy made production traffic look local"
  - "Admin GET routes accepted cross-site requests"
root_cause: logic_error
resolution_type: code_fix
tags: [security, admin, configuration]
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

## Detect it again
Check short tokens with local mode enabled, production without the local switch, and cross-site GET, POST and status requests. A configured token must never fall back to local access.
