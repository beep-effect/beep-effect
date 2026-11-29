---
title: Root CI Turbo graphs run at a width of 4
date: 2026-11-28
reversal: Change `CI_TURBO_CONCURRENCY_ARG` in src/commands/Quality/Tasks.ts to the new width, or drop the flag to return to Turbo's default.
governs:
  - src/commands/Quality/Tasks.ts#CI_TURBO_CONCURRENCY_ARG
enforcedBy: []
---

Root build, check, test and lint Turbo graphs in CI pass `--concurrency=4`, the width tuned for the 8-vCPU, 32 GB fleet workers the heavy lanes run on.

Rejected: Turbo's default width (about 10), under which hosted runners lost communication while stacking multi-GB tsgo processes.
