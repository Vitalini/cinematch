---
title: A latency assertion in a parallel test run measures the machine
module: tests
date: 2026-11-25
problem_type: developer_experience
component: testing_framework
severity: low
symptoms:
  - "The search speed test passed alone (about 6 ms) and failed under load (64 ms)"
root_cause: test_isolation
resolution_type: test_fix
tags: [tests, flaky, performance]
---

# A latency assertion in a parallel test run measures the machine

**Lesson:** a timing assertion inside a parallel run reports the load of the machine. Compare the work with a fixed piece of the same kind of work, timed in the same run, and measure the real budget elsewhere.

## What was done
The first fix took the best of three runs and kept a bound in milliseconds. It still failed on a loaded machine (21 to 32 ms against 20). Since 2026-12-25 the bound is relative:

- `src/server/__tests__/search.test.ts` divides the p95 of the queries by the time of one plain pass over all keys. Both take the best of five turns, one after the other. The bound is 5 passes; the normal value is under 2, also with 40 busy processes. Building the search pairs of every title again on each query gives more than 10.
- `e2e/art.spec.ts` divides the time to build a scene by a fixed piece of text and number work. The bound is 10 yardsticks; the worst scene takes about 2.6. Drawing each scene six times gives about 14.

Choose a yardstick that does the same kind of work, and prove once with a planted fault that the bound still fails.

## What stays weak
- The corpus is random and seldom matches, so the test covers little real work.
- The 150 ms full-catalog route budget is not asserted. It was measured by hand once.
- A yardstick that gets slower together with the code hides the change. Keep it out of the code under test.
- A long wait for the disk is no speed. `src/server/admin/__tests__/backups.test.ts` now uses small folders where the content does not matter, so its time limit only catches a hang.

## Bound the work of parsers too
Give every parser of outside text a worst-case input and a generous time bound. This checks for runaway work, not normal request speed.

- A broken article field with 4,000 spaces took 22 seconds. Split at the first equals sign, bound long fields and limit nesting. `infobox.test.ts` gives three malformed fields together two seconds and separately checks 3,000 nested lists.
- A typed request of about 300 characters of years took 435 ms over 15,582 titles. Each year caused another scan. Index title and alternate keys once. `text-names.test.ts` bounds work rather than elapsed time: after indexing, 60 repeated years must read fewer keys than one pass over the titles.

## Detect it again
If the only failures under load are timing checks in untouched files, run each affected file alone with the same inputs and bound. A pass alone points to contention. Record both results. A repeat failure alone needs investigation. Never widen the bound to make the run pass: change what it measures.

2026-12-25: Check which steps ran before blaming load. A check that stops on the first failure says nothing about later steps. In `scripts/e2e.sh` a failed build stops the browser tests. The outer `scripts/gate.sh --full` records failures and continues. Read each step’s log. Run the steps separately with the same inputs and prerequisites. Rerun each timed-out file alone once with the original limit. Record both results. A pass alone suggests contention, not a clean full run.
