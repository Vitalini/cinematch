---
title: Fail a purge on an unreadable folder
module: film-images
date: 2026-12-25
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "The purge reported zero files deleted when it could not read the folder"
root_cause: logic_error
resolution_type: code_fix
tags: [cleanup, files, errors]
---

# Fail a purge on an unreadable folder

**Lesson:** a missing folder means there are no files. A failed read means the count is unknown.

## Cause
The image store treated a failed directory listing as an empty list. The purge could report success after deleting the rows but leaving the files.

## Fix
In `store.ts`, return an empty list only for `ENOENT`. Let other errors reach the command. In `purge.ts`, print the counts only after the sweep succeeds.

## Detect it again
In `store.test.ts`, keep one file and deny read access to its folder. Require the sweep to fail with `EACCES`. Restore access and check that the next sweep deletes one file. Run this check as a user subject to the folder permissions.
