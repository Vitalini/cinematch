---
title: Fetch film images by slot
module: film-images
date: 2026-12-25
problem_type: integration_issue
component: service_layer
severity: high
symptoms:
  - "A queued download could put a file back after a purge"
root_cause: concurrency
resolution_type: code_fix
tags: [images, streaming, cache, purge]
---

# Fetch film images by slot

**Lesson:** let the caller name a film and a slot. Only the server chooses the file and the host.

## Practice
- In `route.ts`, accept a film id and an allowed pair of kind and size. Read the path from the fresh row. Neither the slot nor the version tag supplies a path or host.
- Apply `tmdbImagePath` before storing the path and again when building the address. Accept one plain JPEG or PNG file name under the fixed host. Follow no redirects.
- In `images.ts`, count bytes as they arrive. Stop above 2 MiB. Allow 8 s for the whole download, not just the headers. Identify JPEG or PNG by the first bytes and require the declared type to match.
- In `store.ts`, share one pending download per key. Wait 10 minutes after a temporary failure and a day after a missing or refused image.

## Detect it again
Send simultaneous requests for one uncached image and count one fetch. Try a false length and a page labelled as an image. Neither may leave a file.

Fill every download slot and queue one more. Purge, then finish all downloads. The folder must stay empty. Record the sweep count before the first wait and check it again before saving. A count taken when the download starts misses a purge while it waited.
