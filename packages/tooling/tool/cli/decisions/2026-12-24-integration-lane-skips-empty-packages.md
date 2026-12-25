---
title: the integration lane leaves out packages whose generated script finds no test file
date: 2026-12-24
reversal: Drop the hasNoIntegrationTest filter from unsplitIntegrationTaskArgs.
governs:
  - src/commands/Quality/Tasks.ts#hasNoIntegrationTest
enforcedBy:
  - "test/quality-tasks.test.ts#keeps scoped unsplit integration owners without split or test-free owners and without widening caller filters"
---

Every library ships the generated `vitest run test/integration --passWithNoTests`, and 117 of 129 packages have no such test. Each still started Vitest, about two minutes of a 393-second job (run 51707982968).

Only the exact generated scripts qualify, and Vitest matches its filter against the path, so a `test` folder with no path holding `test/integration` is a run that prints "No test files found" and passes. Any other script still runs.

Rejected: skipping every package without such a test, whatever its script, because a script without `--passWithNoTests` is meant to fail there.
