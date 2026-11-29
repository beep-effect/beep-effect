---
title: Selected coverage above 300 s of planner weight runs on the shard executor
date: 2026-11-28
reversal: Change `COVERAGE_SELECTED_SINGLE_RUN_MAX_WEIGHT_SECONDS` in src/commands/Quality/Tasks.ts, or raise it past every selection to route all selected scopes through one Turbo invocation.
governs:
  - src/commands/Quality/Tasks.ts#COVERAGE_SELECTED_SINGLE_RUN_MAX_WEIGHT_SECONDS
enforcedBy: []
---

A selected coverage scope whose planner weight (sequential seconds) is above 300 runs through the weighted shard executor, with the full run's prebuild and capped-worker shards; a lighter scope runs as one Turbo invocation. Dependents widen selections well past 300 s: `@beep/md` alone pulls 17 owners, `@beep/professional-desktop` among them.

Rejected: one Turbo invocation for every selected scope, whatever its weight.

Evidence: the 45 hosted scoped jobs of the 2026-08-24 sweep all finished under 300 s of wall clock on the single-invocation path.
