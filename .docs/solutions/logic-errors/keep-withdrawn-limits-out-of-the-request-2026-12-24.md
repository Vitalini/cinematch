---
title: A withdrawn text limit must stay withdrawn
module: picks
date: 2026-12-24
problem_type: logic_error
component: ui
severity: medium
symptoms:
  - "Choosing 150 minutes brought back the two-hour limit from the text"
root_cause: logic_error
resolution_type: code_fix
tags: [request, filters, runtime]
---

# A withdrawn text limit must stay withdrawn

**Lesson:** keep one account of the parts taken back. Changing a control edits the current request. It does not submit the original sentence again.

## Cause
After the person removed the length from "under two hours", choosing a longer limit sent the text again without its list of removed parts. The server read the two hours again and applied the tighter limit.

## Fix
`Tonight.tsx` carries `drop` through changes of length and company. The text stays intact. In `src/server/request-parts.ts`, `takenBack()` removes the named parts from the parsed request, then restores any explicit length or company from the form. Use the same part definitions for the chips and the request.

## Detect it again
Remove the typed two-hour limit. Choose "Up to 150 min" and check both the returned limits and the chips. The other parts must stay. Submit the original sentence as a new request and the two hours must apply again.
