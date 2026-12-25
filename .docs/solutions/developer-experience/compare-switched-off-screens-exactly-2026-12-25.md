---
title: Compare switched-off screens exactly
module: tests
date: 2026-12-25
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "Two captures of the same page differed by a few pixels"
root_cause: test_isolation
resolution_type: test_fix
tags: [browser, screenshots, switches]
---

# Compare switched-off screens exactly

**Lesson:** remove the cause of a difference between identical pages. Do not give the switch the same allowance.

## Cause
A line on half a pixel kept the shade it got while the page loaded. Even two visits to the same server could give different pixels. A tolerance for that difference could also hide a real change with the switch off.

## Fix
Use the same build and catalogue on two servers. Give one no token. Give the other a token and stored rows. Turn off one switch at a time. When only images are off, check the permitted rating credit separately.

In `e2e/film-images-off.spec.ts`, `pageOf` waits for fonts and visible images. It hides the page and shows it again to force a fresh paint. Compare the words and elements exactly. Then use `apart` to compare the image size and every red, green and blue value.

## Detect it again
Change one colour channel by one step at one pixel. The comparison must fail. Check requests and replies too. A page can look right and still ask for a film image or receive an image path.
