---
title: Keep MCP a client of the public API
module: public-api
date: 2026-12-24
problem_type: best_practice
component: service_layer
severity: medium
applies_when: "Adding an MCP tool for an existing HTTP operation"
tags: [mcp, schemas, http]
---

# Keep MCP a client of the public API

**Lesson:** a tool sends one request to the configured app. It does not implement the app’s rules.

## Practice
The import rule for `mcp/` permits only `src/server/public/schemas.ts` from the app. Use those schemas for tool inputs and field descriptions. Leave request limits, age defaults and film admission to the API. Importing the operation table would load server code. Instead, compare each tool’s method, path and schemas with `OPERATIONS` in a test.

`mcp/api-client.ts` takes the address from `CINEMATCH_URL`, never from tool input. The default is `http://localhost:4310`. Plain HTTP is for loopback only. A configured HTTPS address may be remote. Refuse redirects and ask for the final address rather than sending the request to a second host.

## Detect it again
Use `stdio.test.ts` to call all five tools through a child process. Compare their structured answers with direct API calls. Check a refused address and a redirect. Test the deadline directly on `callApi` with a short timeout.
