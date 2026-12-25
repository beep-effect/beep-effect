---
title: a unit package that outlasts its bin runs on two to four Vitest workers
date: 2026-12-24
reversal: Empty CI_COVERAGE_LONG_PACKAGE_WORKERS, so every unsharded package runs on one worker again.
governs:
  - src/commands/Ci/CiCoverage.ts#CI_COVERAGE_LONG_PACKAGE_WORKERS
enforcedBy:
  - "test/ci-coverage.test.ts#gives a package that outlasts its bin more workers and every other package one"
---

A unit bin runs three producers side by side with one worker each, so it never ends before its longest package. With sixteen bins a bin holds about 80 seconds of wall time, and nine packages take longer than that on one worker. `@beep/repo-ai-metrics`, `@beep/professional-desktop` and `@beep/repo-workspaces` sit alone in their bins and use all four vCPUs; the other six share a bin and get two or three workers. More workers than vCPUs in a shared bin only move time between its packages.

Remove a package when it no longer sets its bin's end, or if a file in the bin misses a deadline.

Rejected: a second worker for every package, which puts six workers on four vCPUs; sharding these packages, which costs a hosted job each; `isolate: false` for some integration files, because Vitest does not apply a command-line `--exclude` to projects.
