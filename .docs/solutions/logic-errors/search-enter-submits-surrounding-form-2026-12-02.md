---
title: Enter in search submits the surrounding form
module: onboarding
date: 2026-12-02
problem_type: logic_error
component: ui
severity: high
symptoms:
  - "Enter in the film search saved and closed the About you form"
root_cause: logic_error
resolution_type: code_fix
tags: [forms, search, keyboard]
---

# Enter in search submits the surrounding form

**Lesson:** a search field inside a form can submit that form on Enter, even when search results already arrive as the person types.

## Cause
The About you film search lived inside the profile form. Enter triggered the form submission instead of staying in search.

## Fix
`src/components/FilmSearch.tsx` prevents the default action when the search input receives Enter. Search still updates from the input value. Result buttons use `type="button"`.

This differs from the header's one-field search form, where Enter intentionally submits and the hidden 1 px submit button was removed.

## Detect it again
Press Enter in the About you film search and check that the form stays open without saving. Keep the header's intentional Enter submission separate.
