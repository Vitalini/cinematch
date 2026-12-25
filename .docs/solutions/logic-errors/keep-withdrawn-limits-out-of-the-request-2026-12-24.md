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

2026-12-25: After a mood request, changing the profile answer from Solo to Kids left films without an age tag on the shelf. The saved Solo preset came back as an explicit choice. Build the request in one place from the current answers. In `tonight-request.ts`, `keptCompany` follows the new preset when the saved value only repeated the old one. Keep a deliberate choice. Test each answer in turn: ask first, change one answer, return and check the outgoing request and the rows. For Kids, an old Solo value must not override the new preset.
