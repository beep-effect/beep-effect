---
title: Coverage shard weights are locally measured upper bounds
date: 2026-11-27
reversal: Measure the coverage duration of each task again and replace COVERAGE_TASK_WEIGHT_SECONDS in CoverageScope.ts.
governs:
  - src/commands/Quality/internal/CoverageScope.ts#COVERAGE_TASK_WEIGHT_SECONDS
enforcedBy: []
---

No hosted run reports how long one package's coverage task takes, so the weights come from one local measurement on a loaded workstation. They are upper bounds. They decide which shard a package goes to and are never a time limit.
