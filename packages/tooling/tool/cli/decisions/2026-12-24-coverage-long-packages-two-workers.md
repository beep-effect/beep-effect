---
title: a unit package that outlasts its bin runs on two Vitest workers
date: 2026-12-24
reversal: Empty CI_COVERAGE_LONG_PACKAGES, so every unsharded package runs on one worker again.
governs:
  - src/commands/Ci/CiCoverage.ts#CI_COVERAGE_LONG_PACKAGES
  - src/commands/Ci/CiCoverage.ts#CI_COVERAGE_LONG_PACKAGE_WORKERS_ARG
enforcedBy:
  - "test/ci-coverage.test.ts#gives a package that outlasts its bin a second worker and every other package one"
---

A unit bin runs three producers side by side with one worker each, so a bin never ends before its longest package. In run 51704780716 `@beep/repo-ai-metrics` ran 249 s of a 249 s test phase while a third of its bin's total work was 181 s; `@beep/professional-desktop` ran 192 of 199 s and `@beep/repo-workspaces` 184 of 199 s. These three lead their bins and get a second worker, which makes four workers on four vCPUs until they end.

Remove a package from the set when it no longer sets its bin's end, or if a file in the bin misses a deadline.

Rejected: a second worker for every package, which puts six workers on four vCPUs; sharding these packages, which costs a hosted job each. `@beep/repo-workspaces` keeps `isolate: true`: a split into shared and isolated Vitest projects would have run its integration files in the unit lane, because Vitest does not apply a command-line `--exclude` to projects.
